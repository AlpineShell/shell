import { Suspense, lazy } from "react";
import { useBattery } from "../../../hooks/useBattery";
import { useBluetooth } from "../../../hooks/useBluetooth";
import { useMonitors } from "../../../hooks/useMonitors";
import { useVolume } from "../../../hooks/useVolume";
import { useNetworkStatus } from "../../../hooks/useNetwork";
import { useWifi } from "../../../hooks/useWifi";
import PopupMenu from "../shared/popupMenu";
import StatusFace from "../faces/statusFace";
import { useDarkText } from "../../themeContext";
import ScreenshotChip from "../screenshotChip";

const ControlCenter = lazy(() => import("./controlCenter"));

function toggleWifiRadio(enabled: boolean) {
    void window.shell.network.wifiRadioSet(enabled).catch(() => {});
}

interface StatusControlCenterProps {
    battery: BatteryStatus;
    network: NetworkStatus;
    bluetooth: BluetoothState;
    wifi: WifiState;
}

function StatusControlCenter({ battery, network, bluetooth, wifi }: StatusControlCenterProps) {
    const { volume, setVolume, muted, toggleMute } = useVolume();
    const { monitors, setBrightness: setMonitorBrightness } = useMonitors();

    return (
        <Suspense fallback={null}>
            <ControlCenter
                battery={battery}
                network={network}
                bluetooth={bluetooth}
                volume={volume}
                setVolume={setVolume}
                muted={muted}
                toggleMute={toggleMute}
                monitors={monitors}
                setMonitorBrightness={setMonitorBrightness}
                wifiState={wifi}
                onToggleWifiRadio={toggleWifiRadio}
            />
        </Suspense>
    );
}

export default function StatusIndicator() {
    const darkText = useDarkText();
    const battery = useBattery();
    const network = useNetworkStatus();
    const wifi = useWifi();
    const { state: bluetooth } = useBluetooth();

    return (
        <>
            <ScreenshotChip />
            <PopupMenu
                trigger={<StatusFace bluetooth={bluetooth} network={network} wifiRadio={wifi.radio} battery={battery} darkText={darkText} />}
            >
                <StatusControlCenter battery={battery} network={network} bluetooth={bluetooth} wifi={wifi} />
            </PopupMenu>
        </>
    );
}
