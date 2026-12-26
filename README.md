# VMRM

Pixel-art editor for Minecraft textures, models and particles (Windows, Tauri 2 + React).

## Download

Installers are on the Releases page. VMRM updates itself.

## Repository

| Folder | What |
| --- | --- |
| `vmrm` | The app (Tauri 2 + React). |
| `sdk` | `vmrm-sdk`: types and the `vmrm-plugin` CLI for runtime plugins. |
| `defaultplugin` | Built-in plugin (project types, editors, panels), embedded in the app. |
| `debugplugin` | Developer-only plugin (UI Icons, samples). Not embedded. |
| `ruinblocks` | Example plugin for the Ruin Blocks API. |
| `brushpacks` | Optional brush packs (`.vmbrushpack`) and the scripts that make them. |
| `samples` | Sample models. |

## Build

```
cd vmrm
npm install
npx vmrm-plugin build ../defaultplugin
npx tauri dev
```

## Plugins

A plugin is shared as a `.vmrmplugin` file (a zip of the built `dist`). Make one with `npx vmrm-plugin pack` in the plugin folder, then install it in VMRM from **Plugins**: drop the file on the page, or use **+**.

To translate a plugin, list its dictionaries in `manifest.json`, for example `"locales": { "ja": "locales/ja.json" }`. Each dictionary maps the English text the plugin registers (project types, commands, menus, panels, key actions, options) to the translation, and VMRM shows the translation where that text appears. For text in your own UI, use `api.i18n.useT()` in components or `api.i18n.t("Hello {name}", { name })`. Text without an entry stays as written. The language is chosen in **Settings → Language**.

A document gets `memory`, a store like `shared` that lives while its tab stays open, even when another tab is shown. Use `memory.use("name", "")` instead of `useState` for input that should survive switching tabs; it is cleared when the tab closes.

## Key bindings

Key bindings live in `settings.json` (in VMRM's config folder) under `keys`, one entry per action. Only changed actions are listed; an entry replaces that action's default keys, and `[]` removes them. Add ` (hold)` to make a key work only while it is held, or ` (toggle)` to make it switch on each press. To share bindings, copy the `keys` object into another `settings.json`.

```json
"keys": {
  "vmrm.default.command.canvas-rotate": ["R"],
  "vmrm.default.layers.new": ["Ctrl+Shift+N"],
  "vmrm.default.model.tool.picker": ["I", "Ctrl (hold)"]
}
```

## AI (MCP)

Turn on the MCP server in **Settings → AI**. Besides drawing tools, an AI client can list and create projects (`list_project_types`, `create_project`), browse the explorer (`list_tree`, `tree_menu`, `rename_node`, `move_node`), open documents (`open_doc`), run any operation that can have a key (`list_actions`, `run_action`), edit layers, frames, models and particles, and look at the window (`view_window`).

## Startup image

The image shown while VMRM starts is the `splash` icon: draw it in the UI Icons project (`ui/splash.png`, 320×180), or put a `splash.png` in **Settings → Icons**. Until then VMRM draws it from the current theme: a gradient that gets lighter toward the bottom, with the title bar's VMRM lettering and a thin white underline. It is shown at 2× with sharp pixels, scaled with the display. VMRM saves the current image as `splash.png` in its config folder for the next start; `vmrm/src-tauri/splash.png` is only used on the very first start.

## Notes

- NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
- VMRM does not include any Minecraft assets. Vanilla textures are read at runtime from your own Minecraft installation.

## License

MIT. See `LICENSE`. Third-party licenses: `vmrm/src-tauri/THIRD_PARTY_NOTICES.txt`.
