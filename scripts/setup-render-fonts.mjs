import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

const FONTS_DIR = path.resolve(process.cwd(), "assets", "fonts");

const GOOGLE_TTF_SOURCES = [
  { file: "Montserrat-Black.ttf", url: "https://raw.githubusercontent.com/google/fonts/main/ofl/montserrat/Montserrat%5Bwght%5D.ttf" },
  { file: "Inter-Variable.ttf", url: "https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf" },
  { file: "Anton-Regular.ttf", url: "https://raw.githubusercontent.com/google/fonts/main/ofl/anton/Anton-Regular.ttf" },
  { file: "BebasNeue-Regular.ttf", url: "https://raw.githubusercontent.com/google/fonts/main/ofl/bebasneue/BebasNeue-Regular.ttf" },
  { file: "Oswald-Variable.ttf", url: "https://raw.githubusercontent.com/google/fonts/main/ofl/oswald/Oswald%5Bwght%5D.ttf" },
  { file: "PlayfairDisplay-Variable.ttf", url: "https://raw.githubusercontent.com/google/fonts/main/ofl/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf" },
  { file: "Manrope-Variable.ttf", url: "https://raw.githubusercontent.com/google/fonts/main/ofl/manrope/Manrope%5Bwght%5D.ttf" },
  { file: "PlusJakartaSans-Variable.ttf", url: "https://raw.githubusercontent.com/google/fonts/main/ofl/plusjakartasans/PlusJakartaSans%5Bwght%5D.ttf" },
  { file: "NotoSansDevanagari-Variable.ttf", url: "https://raw.githubusercontent.com/google/fonts/main/ofl/notosansdevanagari/NotoSansDevanagari%5Bwdth%2Cwght%5D.ttf" },
  { file: "NotoNaskhArabic-Variable.ttf", url: "https://raw.githubusercontent.com/google/fonts/main/ofl/notonaskharabic/NotoNaskhArabic%5Bwght%5D.ttf" },
];

async function main() {
  await fsp.mkdir(FONTS_DIR, { recursive: true });
  for (const font of GOOGLE_TTF_SOURCES) {
    const dest = path.join(FONTS_DIR, font.file);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 10_000) {
      console.log(`EXISTS ${font.file}`);
      continue;
    }
    const res = await fetch(font.url, { signal: AbortSignal.timeout(25000) });
    if (!res.ok) {
      throw new Error(`Failed downloading ${font.file}: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    await fsp.writeFile(dest, buf);
    console.log(`DOWNLOADED ${font.file} (${buf.byteLength} bytes)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
