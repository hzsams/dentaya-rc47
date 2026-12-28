import { compareScans, type ScanComparisonInput } from "@/lib/scan-comparison";

// This worker has no account, file or network access through the app. Its only
// input is the in-memory geometry, with no case names or storage identifiers.
self.onmessage = ({ data }: MessageEvent<ScanComparisonInput>) => {
    const result = compareScans(data);
    self.postMessage(result, { transfer: result ? [result.colors.buffer] : [] });
};
