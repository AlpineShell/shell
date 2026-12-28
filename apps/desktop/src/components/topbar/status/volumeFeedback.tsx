import { useVolumeFeedback } from "../../../hooks/useVolumeFeedback";
import { useDarkText } from "../../themeContext";
import VolumeStatus from "./volumeStatus";

export default function VolumeFeedback() {
    const darkText = useDarkText();
    const volume = useVolumeFeedback();
    return <VolumeStatus volume={volume} darkText={darkText} />;
}
