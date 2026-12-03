---
name: godot
description: How Stellar's Godot extension works - a sidebar for a Godot 4 project (project.godot) that shows its facts, scenes, autoloads, export presets and plug-ins, starts the game or one scene (by default embedded in Stellar's Spel panel, without a window of its own) in a single game terminal (Starten, Herstarten, Stoppen), exports a preset headless and opens the project in the Godot editor; and agent tools (godot_check, godot_run, godot_screenshot, godot_tree, godot_tap, godot_swipe, godot_key, godot_type, godot_logs) to check scripts and scenes and to play and look at the running game. Use when a message starts with /godot or $godot, or when asked to run, test, export or change a Godot game, its scenes (.tscn), scripts (.gd/.cs) or project.godot.
---

# How Godot works

Godot is a Stellar extension for Godot 4 projects: a folder with a `project.godot` at its root. Its icon shows only
in windows whose project is one. The sidebar has the project on top (its icon, name and main scene, with
**Starten**, **Herstarten**, **Stoppen** and a button that opens the Godot editor), then sections:

- **Project**: the Godot version the project was made with (from `config/features`) and the one installed, the
  renderer (Forward+, Mobile, Compatibility), the window size and orientation, how many GDScript and C# scripts,
  how many input actions, and the description. When the installed Godot is older than the project's, it says so.
- **Scènes**: every `.tscn` (not in hidden folders, `node_modules`, `build`, `export`, or a nested project), the
  main scene first, then those in `scenes/`, `levels/`, `maps/`, `ui/`, `screens/`, then the rest.
  Each one can be started alone.
- **Autoloads** (a click opens the script), **Exporteren** (the presets of `export_presets.cfg`, each with its
  platform and export path) and **Plug-ins** (the folders in `addons/`, with "uit" for an editor plug-in that
  `project.godot` doesn't enable).

The extension has tools for agents (below); for everything else read and write the project's files, and use the
`godot` command line yourself where it helps.

## Running the game

Starten starts the game (its main scene, `run/main_scene`) in the project's game terminal, titled `Godot: <name>`; a
scene from the list (or a `.tscn` right-clicked in the file tree, "Godot: deze scène starten") starts that scene
alone. There is one game terminal per project: a new start stops what runs there and takes it over, Herstarten runs
the last command again, Stoppen stops it. What the game prints (`print()`, errors with their script and line) is in
that terminal.

The game always runs with Stellar's bridge in it: `godot --path . --embedded --remote-debug tcp://127.0.0.1:<port>
--script <extension>/bridge/stellar_bridge.gd`. The bridge is the main loop, loads the autoloads and the main scene
as Godot would, and talks to the extension over Godot's remote debugger; the project itself is not changed. Errors
and `breakpoint` never stop the game (the extension carries on, as the editor's "ignore errors" does).

- **In the Spel panel** (the default, setting `godot.runIn`): embedded, without a window, a Dock icon or focus of
  its own; the panel shows its live picture, passes clicks and drags on as the mouse and keys as keys (held while
  held), and has a bar at the bottom with Start/Herstarten, Stoppen and a switch between full bleed (the game takes
  the panel's size, the default) and fitted (the project's own size, centred on the panel). When the game
  captures the mouse (`Input.MOUSE_MODE_CAPTURED`), a click locks the pointer in the panel and only its movement goes
  to the game; Esc frees it. Closing the panel stops the game, and so does the extension stopping.
- **In a window** ("Godot: spel starten in een venster", or `where: "window"`): a plain Godot window on the user's
  screen; the tools still work.

## Tools for agents

- `godot_check`: loads every `.gd`, `.tscn` and `.tres` headless and gives what Godot reports, with file and line.
  Quick, no game started: use it after every change to scripts or scenes, before running.
- `godot_run` (`scene`, `where`): starts the game and waits until the bridge is connected. Then:
- `godot_screenshot`: the picture as it is now. Coordinates of the tools below are in its pixels.
- `godot_tree`: the scene tree with each node's type, script, text and where it is on the picture (`[x,y w×h]` of a
  Control, `at x,y` of a Node2D). Hidden nodes and Controls off the picture are listed without their children.
  Quicker and more exact than a screenshot to find something: tap the middle of its rect.
- `godot_tap` (`x`, `y`, `hold_ms`), `godot_swipe`: the left mouse button; the game gets touches from it only when
  the project emulates touch from the mouse (`input_devices/pointing/emulate_touch_from_mouse`).
- `godot_key` (`key` by Godot's name: "A", "Space", "Enter", "Escape", "Left", "Shift", "F1"; `hold_ms` to walk),
  `godot_type` (text into the focused field).
- `godot_logs`: the game terminal's last output and the errors the debugger got. `godot_stop` ends the game.
- `godot_project`: the project's facts and whether its game runs.

Starting the game in the panel puts it on the user's screen in Stellar, so it's fine to do when checking your own
change; say which scene or script you changed. Leave exporting and the editor to the user unless asked.

## The project's files

- Scenes (`.tscn`) and resources (`.tres`) are text; paths inside the project are `res://…` from the folder with
  `project.godot`. Keep `ext_resource` ids and `uid://` references intact when editing a scene by hand.
- `project.godot` holds the name, main scene, autoloads (`[autoload]`), input actions (`[input]`), display and
  rendering settings and the enabled plug-ins. The sidebar reads it each time it loads, so a change shows there.
- `.godot/` is Godot's cache: never edit or commit it.

## Exporting

An export preset is made in the Godot editor (Project → Export), which writes `export_presets.cfg`; without an
export path the sidebar says so and can't export it. Exporteren on a preset runs, in a terminal of its own,
`mkdir -p <folder> && godot --headless --path . --export-release "<preset>" "<export path>"`. That needs Godot's
export templates installed. Export only when asked; signing details for iOS or Android belong in the preset, set by
the user in the editor.

## Godot itself

The extension looks for `godot` or `godot4` on the PATH (also `/opt/homebrew/bin`, `/usr/local/bin`,
`~/.local/bin`) and for `Godot.app` in Applications. When it isn't there the sidebar says so and, on a Mac, offers
to install it (`brew install --cask godot` in a terminal); leave installing to the user. The editor opens with
`godot --path . --editor` on its own, outside Stellar.

## Working with the user

- Say which scene or script you changed, so they know which one to start.
- Match the Godot version in `config/features`: write Godot 4 GDScript (`@export`, `@onready`, `await`), and C#
  only when the project uses it.
- A new project from Stellar's template "Godot-spel" is just a `project.godot` with a name and empty `scenes/` and
  `scripts/`; set `run/main_scene` once there is a first scene, so Starten has something to start.
