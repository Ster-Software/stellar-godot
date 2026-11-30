// The Godot extension's icon in the activity bar: Godot's own app icon (icon.png, the same as in the extension list).
// It only shows in windows whose project has a project.godot (main.mjs). Stellar serves the extension's own files, so
// the logo is the file next to this one.

const LOGO = new URL('./icon.png', import.meta.url).href;

export default function GodotIcon() {
  return <img src={LOGO} alt="" draggable={false} style={{ width: 20, height: 20, display: 'block', borderRadius: 5 }} />;
}
