# The Godot extension's check (godot_check): loads every script and scene of the project without a window, so Godot
# reports what doesn't parse or load (on stderr, with file and line), then quits. lib/check.mjs reads that output.
#   godot --headless --path <project> --script <this file>
extends SceneTree

const SKIP := [".godot", ".import", ".git", "node_modules", "build", "export"]
const KINDS := ["gd", "tscn", "tres"]


func _initialize() -> void:
	var files: Array[String] = []
	_collect("res://", files)
	var failed := 0
	for file in files:
		var resource := ResourceLoader.load(file, "", ResourceLoader.CACHE_MODE_IGNORE)
		if resource == null:
			failed += 1
			printerr("STELLAR-CHECK failed: ", file)
	print("STELLAR-CHECK checked=%d failed=%d" % [files.size(), failed])
	quit(1 if failed > 0 else 0)


func _collect(dir: String, files: Array[String]) -> void:
	var access := DirAccess.open(dir)
	if access == null:
		return
	# Another project.godot below the root is a project of its own.
	if dir != "res://" and access.file_exists("project.godot"):
		return
	for name in access.get_directories():
		if not name.begins_with(".") and not SKIP.has(name):
			_collect(dir.path_join(name), files)
	for name in access.get_files():
		if KINDS.has(name.get_extension()):
			files.append(dir.path_join(name))
