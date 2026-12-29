"""S.I.M.S. (Smart-home In Miniature Scale) as a Home Assistant app.

It serves the page through ingress, keeps the house (rooms, furniture,
devices and imported models) in /data so it is part of Home Assistant's
backups, and passes the page's websocket and REST calls through to Home
Assistant with the app's own token, since a page outside the dashboard is not
handed a connection the way a card is.

Outside Home Assistant, for development:
  HA_URL=http://homeassistant.local:8123 HA_TOKEN=<long-lived token> \
  SIMS_DATA=./data uvicorn app.main:app --port 8099
"""
import asyncio
import time
import base64
import hashlib
import gzip
import json
import logging
import os
import tempfile
from pathlib import Path

import httpx
import websockets
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("sims")

HERE = Path(__file__).parent
WWW = HERE / "www"
DATA = Path(os.environ.get("SIMS_DATA") or ("/data" if Path("/data").is_dir() else HERE.parent / "data"))
DATA.mkdir(parents=True, exist_ok=True)
HOUSE = DATA / "house.json"
PREVIOUS = DATA / "house.previous.json"
ORIGINALS = DATA / "originals"
WANTED = DATA / "wanted.json"

TOKEN = os.environ.get("SUPERVISOR_TOKEN") or os.environ.get("HA_TOKEN")
HA_URL = os.environ.get("HA_URL", "http://supervisor/core").rstrip("/")
HA_WS = HA_URL.replace("http://", "ws://").replace("https://", "wss://") + "/websocket" if HA_URL.endswith("/core") \
    else HA_URL.replace("http://", "ws://").replace("https://", "wss://") + "/api/websocket"
HA_API = HA_URL + "/api"


app = FastAPI(title="S.I.M.S.", docs_url=None, redoc_url=None)
# The page is a few megabytes of script, which squeezes to about a third.
app.add_middleware(GZipMiddleware, minimum_size=2048)


# --------------------------------------------------------------- talking to Home Assistant

async def ha_ws_session():
    """An authenticated websocket to Home Assistant, and its version."""
    if not TOKEN:
        raise HTTPException(503, "Not connected to Home Assistant")
    ws = await websockets.connect(HA_WS, max_size=64 * 1024 * 1024, open_timeout=15)
    hello = json.loads(await ws.recv())
    if hello.get("type") != "auth_required":
        await ws.close()
        raise HTTPException(502, "Home Assistant did not ask to authenticate")
    await ws.send(json.dumps({"type": "auth", "access_token": TOKEN}))
    reply = json.loads(await ws.recv())
    if reply.get("type") != "auth_ok":
        await ws.close()
        raise HTTPException(502, "Home Assistant refused the app's token")
    return ws, reply.get("ha_version", "")


# --------------------------------------------------------------- the house

def read_house():
    try:
        return json.loads(HOUSE.read_text())
    except (OSError, ValueError):
        return None


def set_originals_aside(config: dict) -> bool:
    """Moves the shape a simplified model was imported with out of the house and into a
    file of its own, named by what is in it, leaving its name behind. Only the editor
    wants it, and only to put it back, while it can be most of a house's size."""
    moved = False
    models = config.get("models")
    for model in models.values() if isinstance(models, dict) else []:
        original = model.get("original") if isinstance(model, dict) else None
        if not isinstance(original, dict) or not original.get("parts"):
            continue
        data = json.dumps(original["parts"], sort_keys=True, separators=(",", ":")).encode()
        name = hashlib.sha256(data).hexdigest()
        ORIGINALS.mkdir(parents=True, exist_ok=True)
        write_if_changed(ORIGINALS / f"{name}.json", data)
        model["original"] = {"triangles": original.get("triangles", 0), "stored": name}
        moved = True
    return moved


def tidy_originals():
    """Lets go of the originals neither the house nor its spare names any more. Done only
    as the app starts, so an undo in an open editor always finds its shape."""
    if not ORIGINALS.is_dir():
        return
    try:
        houses = [json.loads(HOUSE.read_text())]
        if PREVIOUS.exists():
            houses.append(json.loads(PREVIOUS.read_text()))
    except (OSError, ValueError):
        return
    named = {
        (model.get("original") or {}).get("stored")
        for house in houses
        for model in (house.get("models") or {}).values()
    }
    for path in ORIGINALS.glob("*.json"):
        if path.stem not in named:
            path.unlink(missing_ok=True)


def lighten_house():
    """A house saved by an older version still holds its originals: moved out once."""
    house = read_house()
    if isinstance(house, dict) and set_originals_aside(house):
        write_house(house)
        log.info("Moved the originals of simplified models out of the house")
    tidy_originals()


def write_house(config):
    """Written whole to a temporary file and moved into place, keeping the last one as a spare."""
    if HOUSE.exists():
        HOUSE.replace(PREVIOUS)
    fd, tmp = tempfile.mkstemp(dir=DATA, suffix=".json")
    with os.fdopen(fd, "w") as f:
        json.dump(config, f, separators=(",", ":"))
    os.replace(tmp, HOUSE)


MODEL_PREFIX = "model:"


def one_room(house: dict, asked: str) -> dict:
    """The house as a room card needs it for one room, by its id or name: every room,
    for the walls they share, the room's own pieces, the other rooms' built-in pieces,
    which are small and cut the doors and windows into the walls they share, and only
    the imported models the room's pieces use, which are most of a house's size.
    With "*" for the room, the rooms alone, for a card's settings to list them."""
    rooms = house.get("rooms") or []
    if asked == "*":
        return {k: v for k, v in house.items() if k not in ("models", "decorations", "devices")}
    lower = asked.strip().lower()
    room = next((r for r in rooms if r.get("id") == asked), None) or next(
        (r for r in rooms if str(r.get("name", "")).strip().lower() == lower), None
    )
    if room is None:
        return house
    pieces = [
        d
        for d in house.get("decorations") or []
        if d.get("room") == room["id"] or not str(d.get("kind", "")).startswith(MODEL_PREFIX)
    ]
    used = {str(d.get("kind", ""))[len(MODEL_PREFIX):] for d in pieces if d.get("room") == room["id"]}
    models = {k: v for k, v in (house.get("models") or {}).items() if k in used}
    return {**house, "decorations": pieces, "models": models}


@app.get("/api/house")
async def get_house(room: str | None = None):
    house = read_house()
    if house is not None:
        return {"config": one_room(house, room) if room else house}
    # A new house starts empty, with the widgets beside it.
    return {"config": {"type": "custom:diorama-card", "rooms": [], "side_panel": True}}


@app.put("/api/house")
@app.post("/api/house")  # the page sends its last change this way as it closes
async def put_house(request: Request):
    body = await request.body()
    # The page sends it gzipped, marked with a header of its own so nothing on
    # the way through ingress tries to unpack it first.
    if request.headers.get("X-Sims-Gzip") == "1":
        try:
            body = gzip.decompress(body)
        except OSError:
            raise HTTPException(400, "Could not unpack the house")
    try:
        config = json.loads(body)
    except ValueError:
        raise HTTPException(400, "Not JSON")
    if not isinstance(config, dict) or not isinstance(config.get("rooms", []), list):
        raise HTTPException(400, "That does not look like a house")
    set_originals_aside(config)
    write_house(config)
    return {"ok": True}


@app.get("/api/originals/{name}")
async def get_original(name: str):
    """The parts of a model as it was imported, for the editor to put back."""
    path = ORIGINALS / f"{name}.json"
    if len(name) != 64 or not all(c in "0123456789abcdef" for c in name) or not path.exists():
        raise HTTPException(404, "That original is no longer kept")
    return FileResponse(path, media_type="application/json")


# --------------------------------------------------------------- pre-drawn rooms

# Each room drawn as its room card's line drawing, by the app's page whenever
# the house is saved, for a room card to show at once without building the
# room in 3D: the ink, a mask saying which piece stands where, and what the
# card needs to know of the pieces. Each is kept with a digest of what the
# room was drawn from, and counts as out of date once that has changed.
PICTURES = DATA / "pictures"
# Each room is drawn from eight sides, see src/lib/roomViews.ts, each an ink
# and a mask picture.
ROOM_VIEW_COUNT = 8
PICTURE_FILES = tuple(f"{key}-{view}.png" for view in range(ROOM_VIEW_COUNT) for key in ("ink", "mask"))


def safe_id(room: str) -> str:
    if not room or not all(c.isalnum() or c in "-_" for c in room) or len(room) > 80:
        raise HTTPException(400, "Not a room id")
    return room


def room_digest(house: dict, room_id: str) -> str:
    """What a room's pictures are drawn from: the rooms, for their walls, without the
    views they open with; the room's own pieces, the doors and windows of the rest, and
    the devices and imported models behind the room's pieces; and the house's settings."""

    rooms = [{k: v for k, v in r.items() if k != "camera" or r.get("id") == room_id} for r in house.get("rooms") or []]
    own = [d for d in house.get("decorations") or [] if d.get("room") == room_id]
    ids = {d.get("id") for d in own}
    shared = [
        d for d in house.get("decorations") or []
        if d.get("room") != room_id and any(w in str(d.get("kind", "")) for w in ("door", "window", "opening", "arch"))
    ]
    devices = [d for d in house.get("devices") or [] if ids & set(d.get("decorations") or [])]
    used = {str(d.get("kind", ""))[len(MODEL_PREFIX):] for d in own}
    # The shape a model had before it was simplified is never drawn.
    models = {
        k: {key: value for key, value in v.items() if key != "original"}
        for k, v in (house.get("models") or {}).items()
        if k in used
    }
    # Nor does how brightly the 3D view is lit show in a drawing.
    apart = ("rooms", "decorations", "devices", "models", "floors", "brightness", "lamp_light", "shadows")
    settings = {k: v for k, v in house.items() if k not in apart}
    floors = [{k: v for k, v in f.items() if k != "camera"} for f in house.get("floors") or []]
    whole = {"rooms": rooms, "own": own, "shared": shared, "devices": devices, "models": models,
             "settings": settings, "floors": floors, "drawn": 4}
    return hashlib.sha1(json.dumps(whole, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def picture_meta(room_id: str):
    try:
        return json.loads((PICTURES / room_id / "meta.json").read_text())
    except (OSError, ValueError):
        return None


# How long after a line drawing card last asked for a room its drawing is kept
# up to date. Drawing a room is slow, so one no dashboard shows is left alone.
WANTED_SECONDS = 60 * 24 * 3600


def read_wanted() -> dict:
    try:
        wanted = json.loads(WANTED.read_text())
    except (OSError, ValueError):
        return {}
    return wanted if isinstance(wanted, dict) else {}


def want_room(room_id: str):
    """Notes that a card shows a room, written down at most once a day."""
    wanted = read_wanted()
    now = time.time()
    if now - wanted.get(room_id, 0) < 24 * 3600:
        return
    wanted[room_id] = now
    write_if_changed(WANTED, json.dumps(wanted).encode())


@app.get("/api/pictures")
async def pictures_status():
    """The rooms whose pictures are missing or out of date, and the rooms cards show,
    for the page to draw again the ones that are both."""
    house = read_house() or {}
    stale = []
    for room in house.get("rooms") or []:
        rid = str(room.get("id", ""))
        meta = picture_meta(rid) if rid and all(c.isalnum() or c in "-_" for c in rid) else None
        if not meta or meta.get("digest") != room_digest(house, rid):
            stale.append(rid)
    since = time.time() - WANTED_SECONDS
    return {"stale": stale, "wanted": [rid for rid, at in read_wanted().items() if at > since]}


def checked_room(room: str, body: dict):
    """The house, the room and the stamp it was saved at, when the pictures sent were
    drawn from it as it is now."""
    room = safe_id(room)
    try:
        stamp = HOUSE.stat().st_mtime_ns
    except OSError:
        stamp = 0
    # The page holds the stamp as a JavaScript number, which keeps only the
    # first sixteen or so of its nineteen digits, so the two are compared at
    # that precision.
    try:
        said = float(body.get("stamp"))
    except (TypeError, ValueError):
        said = None
    if said != float(stamp):
        raise HTTPException(409, "The house has changed since")
    house = read_house() or {}
    if not any(r.get("id") == room for r in house.get("rooms") or []):
        raise HTTPException(404, "No such room")
    return house, room, stamp


# Which open page of the app is drawing which room, and until when, so two
# pages never draw the same room at once. A claim runs out on its own, in
# case its page is closed part way.
CLAIMS: dict[str, tuple[str, float]] = {}
CLAIM_SECONDS = 300


@app.post("/api/pictures/{room}/claim")
async def claim_room(room: str, request: Request):
    """A page claiming a room to draw: refused while another page holds it."""
    room = safe_id(room)
    try:
        by = str((await request.json()).get("by", ""))[:64]
    except ValueError:
        by = ""
    now = time.monotonic()
    holder = CLAIMS.get(room)
    if holder and holder[0] != by and holder[1] > now:
        raise HTTPException(409, "Another page is drawing it")
    CLAIMS[room] = (by, now + CLAIM_SECONDS)
    return {"ok": True}


@app.put("/api/pictures/{room}/view/{view}")
async def put_view(room: str, view: int, request: Request):
    """One of a room's eight views: its ink and its mask."""
    body = await request.json()
    house, room, stamp = checked_room(room, body)
    if not 0 <= view < ROOM_VIEW_COUNT:
        raise HTTPException(400, "No such view")
    folder = PICTURES / room
    folder.mkdir(parents=True, exist_ok=True)
    for key in ("ink", "mask"):
        try:
            data = base64.b64decode(body[key], validate=True)
        except (KeyError, ValueError, TypeError):
            raise HTTPException(400, f"No {key} picture")
        if not data.startswith(b"\x89PNG"):
            raise HTTPException(400, f"The {key} picture is not a PNG")
        write_if_changed(folder / f"{key}-{view}.png", data)
    return {"ok": True}


@app.put("/api/pictures/{room}")
async def put_pictures(room: str, request: Request):
    """What the card needs to know of a room whose views have all been sent, which
    makes its pictures count as drawn from the house as it was saved at `stamp`."""
    body = await request.json()
    house, room, stamp = checked_room(room, body)
    folder = PICTURES / room
    missing = [v for v in range(ROOM_VIEW_COUNT) if not (folder / f"ink-{v}.png").exists()]
    if missing:
        raise HTTPException(400, f"Views {missing} were not sent")
    meta = body.get("meta") or {}
    meta["digest"] = room_digest(house, room)
    meta["drawn"] = stamp
    write_if_changed(folder / "meta.json", json.dumps(meta, separators=(",", ":")).encode())
    # The single view of an older version, if there is one.
    for old in ("ink.png", "mask.png", "shown.png"):
        (folder / old).unlink(missing_ok=True)
    CLAIMS.pop(room, None)
    log.info("Stored the pictures of room %s", room)
    return {"ok": True}


@app.post("/api/pictures/failed")
async def picture_failed(request: Request):
    """A room the page could not draw, and why, written to the app's log."""
    try:
        body = await request.json()
    except ValueError:
        body = {}
    log.warning("Could not draw room %s: %s", str(body.get("room", "?"))[:80], str(body.get("reason", "?"))[:4000])
    return {"ok": True}


@app.get("/api/pictures/room")
async def get_picture_meta(room: str):
    """A room's pictures' metadata, by the room's id or name as a room card names it, and
    whether they are still what the room looks like."""
    house = read_house() or {}
    rooms = house.get("rooms") or []
    lower = room.strip().lower()
    found = next((r for r in rooms if r.get("id") == room), None) or next(
        (r for r in rooms if str(r.get("name", "")).strip().lower() == lower), None
    )
    if found is None:
        raise HTTPException(404, "No such room")
    rid = safe_id(str(found.get("id", "")))
    want_room(rid)
    meta = picture_meta(rid)
    if not meta:
        raise HTTPException(404, "Not drawn yet")
    return {**meta, "fresh": meta.get("digest") == room_digest(house, rid)}


@app.get("/api/pictures/{room}/{name}")
async def get_picture(room: str, name: str):
    room = safe_id(room)
    if name not in PICTURE_FILES:
        raise HTTPException(404, "No such picture")
    path = PICTURES / room / name
    if not path.exists():
        raise HTTPException(404, "Not drawn yet")
    # Kept by the browser, and asked after again each time, which costs little
    # when it has not changed.
    return FileResponse(path, media_type="image/png", headers={"Cache-Control": "no-cache"})


@app.get("/api/house/stamp")
async def house_stamp():
    """When the house was last saved, for the room cards to tell whether to fetch it again."""
    try:
        return {"stamp": HOUSE.stat().st_mtime_ns}
    except OSError:
        return {"stamp": 0}


@app.get("/api/me")
async def me(request: Request):
    """Who is looking, from the headers ingress adds."""
    return {
        "id": request.headers.get("X-Remote-User-Id", ""),
        "name": request.headers.get("X-Remote-User-Display-Name") or request.headers.get("X-Remote-User-Name") or "",
        "connected": bool(TOKEN),
    }


# --------------------------------------------------------------- passing calls through

@app.api_route("/api/ha/{path:path}", methods=["GET", "POST"])
async def ha_rest(path: str, request: Request):
    """Home Assistant's REST API, for the few things only it serves, like a calendar's events."""
    if not TOKEN:
        raise HTTPException(503, "Not connected to Home Assistant")
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.request(request.method, f"{HA_API}/{path}", params=dict(request.query_params),
                                 content=await request.body(),
                                 headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"})
    return Response(r.content, status_code=r.status_code, media_type=r.headers.get("content-type"))


@app.websocket("/api/websocket")
async def websocket_proxy(client: WebSocket):
    """The page's websocket, passed to Home Assistant's own once the app has signed in to it.

    The page goes through the usual handshake, so the standard client library works: it is
    asked to authenticate, and whatever it sends is answered with auth_ok.
    """
    await client.accept()
    try:
        upstream, version = await ha_ws_session()
    except Exception as e:
        log.warning("websocket to Home Assistant failed: %s", e)
        await client.send_text(json.dumps({"type": "auth_invalid", "message": "S.I.M.S. could not reach Home Assistant"}))
        await client.close()
        return
    try:
        await client.send_text(json.dumps({"type": "auth_required", "ha_version": version}))
        await client.receive_text()
        await client.send_text(json.dumps({"type": "auth_ok", "ha_version": version}))

        # Either side going away ends both directions; that is a page being
        # closed or Home Assistant restarting, not an error.
        async def down():
            try:
                async for message in upstream:
                    await client.send_text(message if isinstance(message, str) else message.decode())
            except Exception:
                return

        async def up():
            try:
                while True:
                    await upstream.send(await client.receive_text())
            except Exception:
                return

        tasks = [asyncio.create_task(down()), asyncio.create_task(up())]
        _, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in pending:
            task.cancel()
    except (WebSocketDisconnect, websockets.ConnectionClosed):
        pass
    finally:
        await upstream.close()
        # The page is usually gone already.
        try:
            await client.close()
        except (RuntimeError, WebSocketDisconnect):
            pass


# --------------------------------------------------------------- the room card

# The room card, built with the page, is copied into Home Assistant's www
# folder, where dashboards can load it as /local/sims/sims-card.js, and added
# to the dashboards' resources, so it is in the card picker with nothing to
# install. The app's own address goes at its head, for the card to fetch the
# house through ingress as the signed-in user.
CARD = WWW / "sims-card.js"
CARD_FULL = WWW / "sims-card-full.js"
CARD_FLAT = WWW / "sims-card-flat.js"
HA_CONFIG = Path("/homeassistant")
CARD_DIR = HA_CONFIG / "www" / "sims"
CARD_URL = "/local/sims/sims-card.js"
SUPERVISOR = "http://supervisor"


async def app_info():
    """The app's own slug, ingress address and version, from the Supervisor."""
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(f"{SUPERVISOR}/addons/self/info", headers={"Authorization": f"Bearer {TOKEN}"})
        r.raise_for_status()
        return r.json().get("data", {})


def write_if_changed(target: Path, data: bytes) -> bool:
    """Writes a file whole, in one step, only when it differs from what is there."""
    try:
        if target.read_bytes() == data:
            return False
    except OSError:
        pass
    fd, tmp = tempfile.mkstemp(dir=target.parent, prefix=f".{target.name}.")
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    os.replace(tmp, target)
    return True


def place_card(head: str):
    """Writes the room card where Home Assistant serves it: the small loader every page
    takes, with the app's address at its head, and the full card it fetches, with a
    compressed copy beside it, which Home Assistant sends to any browser that takes it."""
    CARD_DIR.mkdir(parents=True, exist_ok=True)
    write_if_changed(CARD_DIR / "sims-card.js", (head + CARD.read_text(encoding="utf-8")).encode("utf-8"))
    # The full card, and the pre-drawn one a room card drawn as a line drawing takes.
    for source in (CARD_FULL, CARD_FLAT):
        if not source.exists():
            continue
        data = source.read_bytes()
        target = CARD_DIR / source.name
        packed = CARD_DIR / f"{source.name}.gz"
        if write_if_changed(target, data) or not packed.exists():
            write_if_changed(packed, gzip.compress(data, compresslevel=9, mtime=0))


async def register_resource(url: str):
    """Adds the card to the dashboards' resources, or points the one there at this version."""
    ws, _ = await ha_ws_session()
    try:
        await ws.send(json.dumps({"id": 1, "type": "lovelace/resources"}))
        reply = json.loads(await ws.recv())
        if not reply.get("success"):
            log.warning("Could not read the dashboard resources: %s", reply.get("error"))
            return
        ours = [r for r in reply.get("result", []) if str(r.get("url", "")).split("?")[0] == CARD_URL]
        if ours and ours[0].get("url") == url:
            return
        if ours:
            message = {"id": 2, "type": "lovelace/resources/update", "resource_id": ours[0]["id"],
                       "res_type": "module", "url": url}
        else:
            message = {"id": 2, "type": "lovelace/resources/create", "res_type": "module", "url": url}
        await ws.send(json.dumps(message))
        done = json.loads(await ws.recv())
        if done.get("success"):
            log.info("Room card resource set to %s", url)
        else:
            # A dashboard kept in YAML takes its resources from there.
            log.warning("Could not add the room card to the dashboard resources (%s). Add %s as a JavaScript module "
                        "resource by hand.", done.get("error"), url)
    finally:
        await ws.close()


async def install_card():
    if not CARD.exists():
        log.info("No room card was built with this version")
        return
    if not HA_CONFIG.is_dir():
        log.info("Home Assistant's config folder is not mapped, so the room card is not installed")
        return
    try:
        info = await app_info() if os.environ.get("SUPERVISOR_TOKEN") else {}
        head = "globalThis.__SIMS_APP=" + json.dumps({
            "slug": info.get("slug", ""),
            "ingress": info.get("ingress_url", ""),
        }) + ";\n"
        await asyncio.to_thread(place_card, head)
        version = info.get("version") or str(CARD.stat().st_mtime_ns)
        await register_resource(f"{CARD_URL}?v={version}")
    except Exception:  # the app runs on without the card
        log.exception("Could not install the room card")


@app.on_event("startup")
async def startup():
    try:
        await asyncio.to_thread(lighten_house)
    except Exception:  # the house is served as it is
        log.exception("Could not move the originals out of the house")
    asyncio.create_task(install_card())


# --------------------------------------------------------------- the page

@app.get("/")
async def index():
    page = WWW / "index.html"
    if not page.exists():
        return Response("The S.I.M.S. page has not been built.", status_code=500)
    return FileResponse(page, headers={"Cache-Control": "no-cache"})


@app.get("/healthz")
async def healthz():
    return JSONResponse({"ok": True})


class KeptFiles(StaticFiles):
    """The page's script and fonts carry a digest of themselves in their names, so a
    browser can keep them for good and never ask again: a new version has new names."""

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code in (200, 304):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


if (WWW / "assets").is_dir():
    app.mount("/assets", KeptFiles(directory=WWW / "assets"), name="assets")
