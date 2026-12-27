<img src="docs/images/icon.svg" width="128" alt="A lit opal globe table lamp in a wooden cradle, the S.I.M.S. icon">

# S.I.M.S. (Smart-home In Miniature Scale)

A Home Assistant app that turns your home into a small 3D model you can click, with its own page in the sidebar.

This is a fork of [Diorama](https://github.com/CarlesRojas/ha-diorama) by Carles Rojas, with extra features on top. It goes by its own name so it is easy to tell apart from the original, and it runs as an app laid out and styled like the M.A.S.H. app: a header with tabs, charcoal panels, Barlow Condensed capitals for headings and buttons, and a plumbob green accent.

## The diorama

Draw your rooms, furnish them and bind the pieces to your Home Assistant devices. The model shows what your home is doing right now: a lamp glows when its light is on, and a click on it opens the device, with a power button to turn it off. Lamps light their room and cast shadows, and the sun moves through the day.

![Flying into the kitchen to turn on a lamp, walking to the living room to switch on the TV from the side panel, then adding a ceiling fan to the bedroom in the editor, binding it to a device, then turning it on from the house and lowering the projector screen](docs/images/demo.gif)

A sharper version of the clip is in [docs/video/demo.mp4](docs/video/demo.mp4).

## Widgets

The app comes with its own widgets in the same look as the model, beside the 3D view: one for each device you placed, grouped by room. Devices that switch on and off have a power button, and a tap anywhere else opens the device's details.

![A thermostat dial dragged down, a brightness slider, a front door opened with two taps, an all lights group and a robot vacuum started from its own button](docs/images/widgets.gif)

## The editor

Everything is built inside the app, in its full-screen editor. The plan sits on top, a live 3D preview below and the catalog on the right. Draw rooms, drop pieces in, drag them, snap them to walls, tweak their style and colors, and pick the entity each one stands for.

![The editor with the sofa selected](docs/images/editor.png)

## Room cards

Each room can also go on a dashboard of its own, as a card that shows just that room. The app adds the card to Home Assistant's dashboards when it starts, so there is nothing to install.

1. On any dashboard, add the **S.I.M.S. room** card and pick the room.
2. If you like, set **Looking down** and **Zoom** under **Room card views** in the app's **Settings** tab. They apply to every room card.

The card shows the room from one of eight sides, the compass points round it, and the arrows along its bottom turn it to the next. It opens on the side nearest a view saved for the room with **Use current view** in the editor, or otherwise the standard one. It does not pan or zoom, which keeps it quick. Everything in the room still shows what it is doing and can be pressed, as in the app. Round the edge, a label for each device in the room is joined to it by a line and says how it stands, such as a light's power and brightness; press a label for the device's own dialog. In the card's settings, **Style** can also make the room a pen drawing: every edge a line, and each surface hatched more closely the darker its color. To set it by hand, a piece's **Hatching** section in the editor picks, for each of its colors, which lines to draw (upright, upright and diagonal, a crosshatch, or a crosshatch with upright lines) and how far apart. A room's own **Hatching** section does the same for its floor and walls. The **Line drawing** button over the editor's 3D view shows the house drawn that way while you set it. Changes made in the editor reach the card within half a minute.

Each card keeps a picture of its room in the browser and shows it the moment it opens, while the live view is built behind it, then fades over to the live view once that is ready. The picture is taken again every time, so it keeps up with the room.

A room card drawn as a line drawing does not build the room in 3D at all. After the house is saved, the app's page draws the line drawing of each changed room that such a card shows, from all eight sides and out of sight, once you have left the page alone for half a minute, and keeps them. The card then shows that drawing at once and colors it in as things change: each piece that is on is filled with its color behind its lines, and a light that is on glows softly round it. Pressing a piece switches it, and holding it opens its dialog, as on the 3D card. A room that has not been drawn yet shows in 3D until it has. The app's **Settings** tab shows how many rooms are drawn, which are waiting, and has a **Redraw all rooms** button, and a **Redraw** button beside each room to draw just that one again. Things that move, such as a door or a blind, show as they were when the room was last drawn.

A piece that switches on, such as a light, a TV or a robot vacuum, has a **Fill when on** setting in the editor for what fills it in a line drawing while it is on: for a light, the color it is lit or a color of your own, and for anything else a color of your own or none.

In YAML:

```yaml
type: custom:sims-room-card
room: Kitchen
aspect_ratio: '16:9'
style: drawing
callouts: true
```

`room` is the room's name or its id. `aspect_ratio`, `style` (`shaded` or `drawing`) and `callouts` (on unless `false`) are optional.

## House card

The **S.I.M.S. house** card puts the whole house on a dashboard as the app shows it, without the editor: turn, zoom and press things just as in the app. It opens with the view saved in the editor, and like a room card it shows a picture from last time while the live view comes in.

```yaml
type: custom:sims-house-card
aspect_ratio: '16:9'
style: shaded
```

Both settings are optional. Without `aspect_ratio` the card takes the shape set in the app, and `style: drawing` draws the house as a line drawing.

## Install

1. In Home Assistant go to **Settings → Apps → App store**, open the **⋮** menu and choose **Repositories**.
2. Add `https://github.com/Hnners/ha-diorama` and close the dialog.
3. Find **S.I.M.S.** in the store, install it, turn on **Show in sidebar**, and start it.

The house is kept in the app itself, so it is part of Home Assistant's backups.

The app has three parts:

- **House**: the 3D model with its widgets beside it. Tap a device to see it and control it.
- **Edit house**: the full-screen editor, to draw rooms, furnish them and place devices.
- **Settings**: everything else, like the sun, the floors and which widgets show.

Updates come through **Settings → Updates** like any other app.

### Building the app

The app's page is built from this repo with `pnpm build:app`, into `sims/app/www`. The release workflow does this, sets the app's version and commits the result, so Home Assistant offers the update. To work on it with a real Home Assistant:

```bash
pnpm build:app
cd sims
pip install -r requirements.txt
HA_URL=http://homeassistant.local:8123 HA_TOKEN=<long-lived token> SIMS_DATA=./data uvicorn app.main:app --port 8099
```

## Start building

New to it? This five minute tutorial, made for the original Diorama card, builds a small home from scratch: two rooms, a lamp and a fan bound to real devices, a camera view for each room and the widgets beside it. The editor works the same way in the app.

[![The tutorial in four steps: trace a room, furnish it, bind your devices and use it on a dashboard](docs/images/tutorial-steps.jpg)](https://cdn.jsdelivr.net/gh/CarlesRojas/ha-diorama@main/docs/tutorial/tutorial.mp4)

[Watch the tutorial video](https://cdn.jsdelivr.net/gh/CarlesRojas/ha-diorama@main/docs/tutorial/tutorial.mp4)

Or, in short:

1. Open S.I.M.S. from the sidebar and press **Edit house**.
2. Trace your first room on the grid.
3. Open the catalog and drop in a ceiling light and a sofa.
4. Select the light and pick the Home Assistant entity it stands for.
5. Save & Close, then click the light in the house and turn it on. It lights up, and so does the real one.
