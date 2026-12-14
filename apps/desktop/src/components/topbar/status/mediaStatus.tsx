import { Suspense, lazy, useCallback } from "react";
import { useAudioPeak } from "../../../hooks/useAudioPeak";
import { useMediaSession } from "../../../hooks/useMediaSession";
import { useMediaTimeline } from "../../../hooks/useMediaTimeline";
import { useMediaVisualizer } from "../../../hooks/useMediaVisualizer";
import { useVolumeFeedback } from "../../../hooks/useVolumeFeedback";
import { useDarkText } from "../../themeContext";
import PopupMenu from "../shared/popupMenu";
import MediaFace from "../faces/mediaFace";
import VolumeStatus from "./volumeStatus";

const MediaMenu = lazy(() => import("./mediaMenu"));

interface MediaMenuContainerProps {
    media: ReturnType<typeof useMediaSession>;
    onSeek: (positionMs: number) => Promise<boolean>;
    darkText: boolean;
}

function MediaMenuContainer({ media, onSeek, darkText }: MediaMenuContainerProps) {
    const timeline = useMediaTimeline();
    return (
        <Suspense fallback={null}>
            <MediaMenu media={media} timeline={timeline} onSeek={onSeek} darkText={darkText} />
        </Suspense>
    );
}

export default function MediaStatus() {
    const darkText = useDarkText();
    const media = useMediaSession();
    const seek = useCallback((positionMs: number) => window.shell.media.seek(positionMs).then((result) => result.success), []);
    const showVisualizer = useMediaVisualizer();
    const showAppIcon = !showVisualizer && !!media.appIcon;
    const peak = useAudioPeak(!!media.title && media.playing && !showAppIcon);
    const volume = useVolumeFeedback();

    if (!media.title) return <VolumeStatus volume={volume} darkText={darkText} />;

    return (
        <PopupMenu
            triggerBackground={false}
            onOpen={() => window.shell.media.session().then(media.update)}
            trigger={<MediaFace title={media.title} appIcon={showAppIcon ? media.appIcon : null} peak={peak} darkText={darkText} volume={volume} />}
        >
            <MediaMenuContainer media={media} onSeek={seek} darkText={darkText} />
        </PopupMenu>
    );
}
