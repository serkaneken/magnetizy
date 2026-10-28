import { describe, expect, it } from "vitest";
import {
  fetchPublicPage,
  FetchPageError,
  htmlToText,
  isPublicAddress,
  parsePublicUrl,
  pdfToText,
  publicOnlyLookup,
  urlSourceSchema,
} from "../src/knowledge";

/** Smallest valid single-page PDF with one line of text, xref offsets computed. */
function tinyPdf(text: string): Uint8Array {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

describe("htmlToText", () => {
  it("keeps the content, drops page chrome and scripts", () => {
    const { title, text } = htmlToText(`
      <html><head><title> Yıldız Kuaför </title><style>p{color:red}</style></head>
      <body>
        <nav>Ana sayfa | Hakkımızda</nav>
        <main>
          <h1>Fiyatlarımız</h1>
          <p>Saç kesimi&nbsp;350 TL</p><p>Fön 200 TL</p>
          <script>alert("x")</script>
        </main>
        <footer>© 2026</footer>
      </body></html>`);
    expect(title).toBe("Yıldız Kuaför");
    expect(text).toBe("Fiyatlarımız\n\nSaç kesimi 350 TL\n\nFön 200 TL");
  });
});

describe("pdfToText", () => {
  it("extracts the text of a PDF", async () => {
    expect(await pdfToText(tinyPdf("Randevu icin bizi arayin"))).toContain("Randevu icin bizi arayin");
  });
});

describe("public URL checks", () => {
  it.each(["8.8.8.8", "2606:4700::1111"])("allows public address %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });

  it.each([
    "127.0.0.1",
    "10.0.0.5",
    "192.168.1.1",
    "172.16.0.1",
    "169.254.169.254",
    "::1",
    "fc00::1",
    "0.0.0.0",
  ])("blocks internal address %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each([
    ["ftp://example.com", "invalid_url"],
    ["https://user:pw@example.com", "invalid_url"],
    ["https://example.com:6379", "invalid_url"],
    ["http://127.0.0.1/", "blocked_address"],
    ["http://[::1]/", "blocked_address"],
    ["http://169.254.169.254/latest/meta-data", "blocked_address"],
    ["http://localhost/", "blocked_address"],
    ["not a url", "invalid_url"],
  ])("rejects %s", (url, code) => {
    expect(() => parsePublicUrl(url)).toThrow(new FetchPageError(code as FetchPageError["code"]));
  });

  it("blocks hostnames that resolve to internal addresses", async () => {
    const error = await new Promise<NodeJS.ErrnoException | null>((resolve) =>
      publicOnlyLookup("localhost.", {}, (err) => resolve(err)),
    );
    expect(error?.code).toBe("EBLOCKED");
  });

  it("refuses to fetch internal addresses", async () => {
    await expect(fetchPublicPage("http://127.0.0.1/")).rejects.toThrow("blocked_address");
  });

  it("adds https to bare domains", () => {
    expect(urlSourceSchema.parse({ url: " salonum.com " }).url).toBe("https://salonum.com");
    expect(urlSourceSchema.safeParse({ url: "http://10.0.0.1" }).success).toBe(false);
  });
});
