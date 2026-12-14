# The Godot extension's bridge into a running game: Stellar starts the game with
#   godot --path <project> [--embedded] --remote-debug tcp://127.0.0.1:<port> --script <this file> -- --stellar-scene=res://…
# so the project itself stays as it is. As the main loop it loads the project's autoloads (Godot does that) and its
# main scene (or the scene asked for), then talks to the extension over Godot's own remote debugger: it sends the
# game's picture as JPEG frames when asked, a PNG screenshot, the scene tree, what it takes (stats), and plays touches
# and keys into it.
# Every message to the extension is "stellar:<name>"; the extension's come in as "stellar:<name>" too.
extends SceneTree

const PREFIX := "stellar"
const JPEG_QUALITY := 0.75
const MAX_TREE_NODES := 600
const SILENT_DB := -80.0

var _streaming := false
var _fps := 30
var _waiting_ack := false
var _last_frame_ms := 0
var _mouse_mode := -1
var _pointer := Vector2.ZERO
# The game's own Master volume (dB) at start: the panel's slider goes on top of it, so 100% leaves the game as it is.
var _master_db := 0.0


func _initialize() -> void:
	_master_db = AudioServer.get_bus_volume_db(0)
	var scene: String = _user_arg("scene", "")
	if scene.is_empty():
		scene = str(ProjectSettings.get_setting("application/run/main_scene", ""))
	if not scene.is_empty():
		change_scene_to_file(scene)
	if EngineDebugger.is_active():
		EngineDebugger.register_message_capture(PREFIX, _on_message)
		EngineDebugger.send_message("%s:hello" % PREFIX, [Engine.get_version_info().string, scene, OS.get_process_id()])


func _process(_delta: float) -> bool:
	# The game captured the mouse (an FPS, a driving camera) or freed it: the panel locks or frees the pointer.
	if EngineDebugger.is_active() and Input.mouse_mode != _mouse_mode:
		_mouse_mode = Input.mouse_mode
		_send("mouse", [_mouse_mode])
	if _streaming and not _waiting_ack and Time.get_ticks_msec() - _last_frame_ms >= 1000 / maxi(_fps, 1):
		_send_frame()
	return false


func _user_arg(name: String, fallback: String) -> String:
	var prefix := "--stellar-%s=" % name
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with(prefix):
			return arg.substr(prefix.length())
	return fallback


func _send(name: String, data: Array) -> void:
	EngineDebugger.send_message("%s:%s" % [PREFIX, name], data)


func _picture() -> Image:
	return root.get_texture().get_image()


func _send_frame() -> void:
	var image := _picture()
	if image == null or image.is_empty():
		return
	_last_frame_ms = Time.get_ticks_msec()
	_waiting_ack = true
	_send("frame", [image.save_jpg_to_buffer(JPEG_QUALITY), image.get_width(), image.get_height()])


func _on_message(message: String, data: Array) -> bool:
	match message:
		"stream":
			_fps = int(data[0]) if data.size() > 0 else 0
			_streaming = _fps > 0
			_waiting_ack = false
		"ack":
			_waiting_ack = false
		"pointer":
			_play_pointer(str(data[0]), Vector2(float(data[1]), float(data[2])))
		"motion":
			_play_motion(Vector2(float(data[0]), float(data[1])))
		"key":
			_play_key(str(data[0]), bool(data[1]), str(data[2]) if data.size() > 2 else "")
		"text":
			_play_text(str(data[0]))
		"mute":
			# The panel's mute button: all of the game's sound (its Master bus) off or on again.
			AudioServer.set_bus_mute(0, bool(data[0]) if data.size() > 0 else true)
		"volume":
			# The panel's slider, 0–1: on top of the game's own Master volume.
			AudioServer.set_bus_volume_db(0, _master_db + maxf(linear_to_db(clampf(float(data[0]), 0.0, 1.0)), SILENT_DB))
		"screenshot":
			var image := _picture()
			_send("reply", [int(data[0]), image.save_png_to_buffer(), image.get_width(), image.get_height()])
		"tree":
			_send("reply", [int(data[0]), JSON.stringify(_tree())])
		"stats":
			_send("reply", [int(data[0]), JSON.stringify(_stats())])
		_:
			return false
	return true


# Touches arrive in the picture's pixels, which are the window's: the game gets them as the mouse (and so as touches
# when the project emulates touch from the mouse).
func _play_pointer(phase: String, at: Vector2) -> void:
	var p := at
	if phase == "down":
		_move_to(p, 0)
	if phase == "move":
		_move_to(p, MOUSE_BUTTON_MASK_LEFT)
		return
	var button := InputEventMouseButton.new()
	button.button_index = MOUSE_BUTTON_LEFT
	button.pressed = phase == "down"
	button.button_mask = MOUSE_BUTTON_MASK_LEFT if button.pressed else 0
	button.position = p
	button.global_position = p
	Input.parse_input_event(button)
	_pointer = p


# The mouse captured (pointer lock in the panel): only the movement, from the middle of the window, as Godot gives it
# in MOUSE_MODE_CAPTURED.
func _play_motion(relative: Vector2) -> void:
	var middle := Vector2(DisplayServer.window_get_size()) / 2.0
	var motion := InputEventMouseMotion.new()
	motion.position = middle
	motion.global_position = middle
	motion.relative = relative
	motion.screen_relative = relative
	motion.button_mask = Input.get_mouse_button_mask()
	Input.parse_input_event(motion)


func _move_to(p: Vector2, mask: int) -> void:
	var motion := InputEventMouseMotion.new()
	motion.position = p
	motion.global_position = p
	motion.relative = p - _pointer
	motion.button_mask = mask
	Input.parse_input_event(motion)
	_pointer = p


# `key` is Godot's name of a key ("A", "Space", "Left", "Enter"); `text` the character it types, if any.
func _play_key(key: String, pressed: bool, text: String) -> void:
	var event := InputEventKey.new()
	var code := OS.find_keycode_from_string(key)
	event.keycode = code
	event.physical_keycode = code
	event.pressed = pressed
	if pressed and text.length() == 1:
		event.unicode = text.unicode_at(0)
	Input.parse_input_event(event)


func _play_text(text: String) -> void:
	for character in text:
		var key := "Enter" if character == "\n" else ("Space" if character == " " else character.to_upper())
		_play_key(key, true, "" if character == "\n" else character)
		_play_key(key, false, "")


# The scene tree for an agent: each node with its type, script, and where it is on the picture (a Control's rect, a
# Node2D's position on screen), so it knows where to tap.
# What the game takes, from Godot's own monitors (the editor's Monitors tab): frame rate, time per frame, memory
# (static is 0 in an export template), what is in the scene and what the renderer draws.
func _stats() -> Dictionary:
	return {
		"fps": Performance.get_monitor(Performance.TIME_FPS),
		"process_ms": Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0,
		"physics_ms": Performance.get_monitor(Performance.TIME_PHYSICS_PROCESS) * 1000.0,
		"memory": Performance.get_monitor(Performance.MEMORY_STATIC),
		"video_memory": Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED),
		"objects": Performance.get_monitor(Performance.OBJECT_COUNT),
		"nodes": Performance.get_monitor(Performance.OBJECT_NODE_COUNT),
		"orphans": Performance.get_monitor(Performance.OBJECT_ORPHAN_NODE_COUNT),
		"draw_calls": Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),
		"primitives": Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME),
	}


func _tree() -> Dictionary:
	var count := [0]
	return {
		"current_scene": current_scene.scene_file_path if current_scene else "",
		"size": [root.get_texture().get_width(), root.get_texture().get_height()],
		"root": _node_info(root, count),
	}


func _node_info(node: Node, count: Array) -> Dictionary:
	count[0] += 1
	var info := {"name": str(node.name), "type": node.get_class()}
	var script: Script = node.get_script()
	if script and not script.resource_path.is_empty():
		info["script"] = script.resource_path
	# What isn't seen (hidden, or a Control wholly off the picture, such as another page of a carousel) is listed
	# without what is inside it, so the tree stays about the screen.
	if node is CanvasItem and not node.is_visible_in_tree():
		info["hidden"] = true
		return info
	if node is Control:
		var to_screen: Transform2D = node.get_viewport().get_screen_transform() * node.get_global_transform_with_canvas()
		var top_left: Vector2 = to_screen * Vector2.ZERO
		var bottom_right: Vector2 = to_screen * (node as Control).size
		var on_picture := Rect2(top_left, bottom_right - top_left).abs()
		if on_picture.size != Vector2.ZERO:
			info["rect"] = [roundi(on_picture.position.x), roundi(on_picture.position.y), roundi(on_picture.size.x), roundi(on_picture.size.y)]
			if not on_picture.intersects(Rect2(Vector2.ZERO, Vector2(DisplayServer.window_get_size()))):
				info["offscreen"] = true
				return info
		for property in ["text", "placeholder_text"]:
			if property in node and str(node.get(property)) != "":
				info[property] = str(node.get(property)).left(80)
		if node is BaseButton and node.disabled:
			info["disabled"] = true
	elif node is Node2D:
		var on_screen: Vector2 = node.get_viewport().get_screen_transform() * node.get_global_transform_with_canvas().origin
		info["at"] = [roundi(on_screen.x), roundi(on_screen.y)]
	elif node is Node3D and node.is_inside_tree():
		var p: Vector3 = node.global_position
		info["position"] = [snappedf(p.x, 0.01), snappedf(p.y, 0.01), snappedf(p.z, 0.01)]
	var children: Array = []
	for child in node.get_children():
		if count[0] >= MAX_TREE_NODES:
			info["truncated"] = true
			break
		children.append(_node_info(child, count))
	if not children.is_empty():
		info["children"] = children
	return info
