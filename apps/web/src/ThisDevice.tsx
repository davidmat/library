/**
 * Membership's "This device" (epic #131, part 1; decision 521): whether the Library is installed
 * here, with Install where the browser lets a page offer it and one line on how elsewhere. The
 * app never offers to install by itself; this section is the only place. Below it, what is kept
 * for reading offline (part 3, decision 525), with "Remove offline copies".
 */
import { useCallback, useEffect, useState } from "react";
import { isStandalone, useInstall } from "./install";
import { formatBytes, inSafariTab, removeOfflineCopies, type Storage, storageUse } from "./offline";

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
      <OfflineCopies />
    </section>
  );
}

function OfflineCopies() {
  const [storage, setStorage] = useState<Storage | null>(null);
  const [removed, setRemoved] = useState(false);
  const read = useCallback(() => {
    storageUse().then(setStorage, () => setStorage({ used: null, persisted: false }));
  }, []);
  useEffect(read, [read]);
  return (
    <div className="offline-copies">
      <h3>Offline copies</h3>
      <p>
        {storage?.used != null
          ? `${formatBytes(storage.used)} kept on this device: the app, and the Reading shelf and what you opened, to read without a network.`
          : "The app, the Reading shelf and what you opened are kept on this device, to read without a network."}{" "}
        {storage?.persisted
          ? "They stay until you remove them."
          : "The browser may remove them when it runs out of space."}
      </p>
      {inSafariTab(navigator.userAgent, isStandalone()) ? (
        <p className="muted">
          Safari deletes them after seven days without a visit; the installed app keeps them.
        </p>
      ) : null}
      <button
        type="button"
        onClick={async () => {
          await removeOfflineCopies();
          setRemoved(true);
          read();
        }}
      >
        Remove offline copies
      </button>
      {removed ? <p role="status">Offline copies removed. The app itself stays.</p> : null}
    </div>
  );
}
