import "server-only";
import QRCode from "qrcode";

/** QR code as inline SVG markup; drawn on the server so printing never waits for a script. */
export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
}
