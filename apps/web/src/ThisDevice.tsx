/**
 * Membership's "This device" (epic #131, part 1; decision 521): whether the Library is installed
 * here, with Install where the browser lets a page offer it and one line on how elsewhere. The
 * app never offers to install by itself; this section is the only place.
 */
import { useInstall } from "./install";

export function ThisDeviceSection() {
  const install = useInstall();
  return (
    <section aria-labelledby="this-device" id="this-device-section" className="settings-section">
      <h2 id="this-device">This device</h2>
      {install.kind === "installed" ? (
        <p>The Library is installed on this device.</p>
      ) : install.kind === "offered" ? (
        <div className="this-device-install">
          <p>Install the Library to open it from the Dock, the taskbar or the Home Screen.</p>
          <button type="button" className="primary" onClick={() => void install.install()}>
            Install
          </button>
        </div>
      ) : (
        <p>Install the Library to open it from the Dock or the Home Screen. {install.hint}</p>
      )}
    </section>
  );
}
