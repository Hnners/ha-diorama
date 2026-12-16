//#region src/lib/posters.ts
var e = "posters", t = null;
function n() {
	return t ??= new Promise((t) => {
		try {
			if (typeof indexedDB > "u") return t(null);
			let n = indexedDB.open("sims-posters", 1);
			n.onupgradeneeded = () => n.result.createObjectStore(e), n.onsuccess = () => t(n.result), n.onerror = () => t(null), n.onblocked = () => t(null);
		} catch {
			t(null);
		}
	}), t;
}
async function r(t) {
	let r = await n();
	return r ? new Promise((n) => {
		try {
			let i = r.transaction(e).objectStore(e).get(t);
			i.onsuccess = () => n(i.result instanceof Blob ? i.result : null), i.onerror = () => n(null);
		} catch {
			n(null);
		}
	}) : null;
}
//#endregion
//#region src/theme.ts
var i = 10, a = 32, o = (e) => e * e * (3 - 2 * e), s = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><mask id="m"><rect width="100%" height="100%" rx="${i}vmin" fill="#fff"/>${Array.from({ length: a }, (e, t) => {
	let n = t === 31 ? 1 : o((t + 1.5) / a);
	return `<rect width="100%" height="100%" rx="${i}vmin" fill="none" stroke="#000" stroke-opacity="${(1 - (t === 0 ? 0 : o((t + .5) / a)) / n).toFixed(4)}" stroke-width="${(14 * (t + 1) / a).toFixed(3)}vmin"/>`;
}).join("")}</mask><rect width="100%" height="100%" mask="url(#m)"/></svg>`, c = `url("data:image/svg+xml,${encodeURIComponent(s)}") center / 100% 100% no-repeat`, l = 1500, u = [{
	type: "sims-room-card",
	full: "sims-room-card-full",
	whole: !1,
	name: "S.I.M.S. room",
	description: "One room of your S.I.M.S. house, from the view saved for it, with its devices live"
}, {
	type: "sims-house-card",
	full: "sims-house-card-full",
	whole: !0,
	name: "S.I.M.S. house",
	description: "Your whole S.I.M.S. house as the app shows it, without the editor, with its devices live"
}];
function d(e) {
	let t = new URL(import.meta.url);
	return t.pathname = t.pathname.replace(/[^/]*$/, e), t.href;
}
var f = () => d("sims-card-full.js"), p = "sims-room-card-flat", m = null;
function h() {
	return m ??= import(
		/* @vite-ignore */
		d("sims-card-flat.js")
).then(() => customElements.whenDefined(p)), m;
}
var g = (e, t) => !e.whole && t?.style === "drawing", _ = null;
function v(e) {
	return _ ??= import(
		/* @vite-ignore */
		f()
), _.then(() => customElements.whenDefined(e.full)).then(() => customElements.get(e.full));
}
var y = (e, t) => `${t ? "*house" : e.room ?? ""}|${e.aspect_ratio ?? ""}${e.style === "drawing" ? "|drawing" : ""}`, b = class extends HTMLElement {
	config = null;
	connection = null;
	inner = null;
	picture = null;
	pictureUrl = null;
	setConfig(e) {
		if (!e || typeof e != "object") throw Error("The card needs its settings");
		this.config = e, this.inner ? this.inner.setConfig(e) : this.showPicture();
	}
	set hass(e) {
		this.connection = e, this.inner && (this.inner.hass = e);
	}
	connectedCallback() {
		this.style.display = "block", this.style.position = "relative", (g(this.kind, this.config) ? h() : v(this.kind)).then(() => this.handOver());
	}
	async showPicture() {
		let e = this.config;
		if (!e || this.picture) return;
		let t = await r(y(e, this.kind.whole));
		if (!t || this.inner || this.picture) return;
		this.pictureUrl = URL.createObjectURL(t);
		let n = document.createElement("img");
		n.src = this.pictureUrl, n.alt = "", n.style.cssText = "display:block;width:100%", n.style.setProperty("mask", c), n.style.setProperty("-webkit-mask", c), this.picture = n, this.prepend(n);
	}
	handOver() {
		if (this.inner || !this.config) return;
		let e = document.createElement(g(this.kind, this.config) ? p : this.kind.full);
		e.setConfig(this.config), this.connection && (e.hass = this.connection), this.inner = e, this.append(e);
		let t = this.picture;
		t && (t.style.position = "absolute", t.style.inset = "0", t.style.height = "100%", t.style.objectFit = "cover", t.style.pointerEvents = "none", setTimeout(() => {
			t.remove(), this.pictureUrl && URL.revokeObjectURL(this.pictureUrl), this.picture = null;
		}, l));
	}
	getCardSize() {
		return 6;
	}
	getGridOptions() {
		return {
			columns: 12,
			rows: "auto"
		};
	}
}, x = window;
x.customCards ??= [];
for (let e of u) customElements.get(e.type) || customElements.define(e.type, class extends b {
	kind = e;
	static async getConfigForm() {
		return (await v(e)).getConfigForm();
	}
	static async getStubConfig(t) {
		return (await v(e)).getStubConfig(t);
	}
}), x.customCards.some((t) => t.type === e.type) || x.customCards.push({
	type: e.type,
	name: e.name,
	description: e.description,
	preview: !1
});
//#endregion
