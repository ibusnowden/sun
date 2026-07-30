/**
 * `read` decodes a file as UTF-8. Handed a PNG, Node replaces every invalid
 * byte with U+FFFD and the split on "\n" produces arbitrary "lines", so the
 * tool reports `ok: true — Read 100 line(s)` over pure noise. The model has no
 * way to tell that apart from a real read, so it reasons on garbage instead of
 * reaching for a tool that could actually inspect the file.
 *
 * A refusal that names the format is strictly more useful than a successful
 * lie: it costs one turn and points at the way out.
 */

const SIGNATURES: ReadonlyArray<readonly [string, readonly number[]]> = [
  ["a PNG image", [0x89, 0x50, 0x4e, 0x47]],
  ["a JPEG image", [0xff, 0xd8, 0xff]],
  ["a GIF image", [0x47, 0x49, 0x46, 0x38]],
  ["a PDF document", [0x25, 0x50, 0x44, 0x46]],
  ["an ELF binary", [0x7f, 0x45, 0x4c, 0x46]],
  ["a ZIP archive", [0x50, 0x4b, 0x03, 0x04]],
  ["a gzip archive", [0x1f, 0x8b]],
  ["an xz archive", [0xfd, 0x37, 0x7a, 0x58, 0x5a]],
  ["a zstd archive", [0x28, 0xb5, 0x2f, 0xfd]],
  ["a SQLite database", [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65]],
];

/** How much of the file to sniff. Enough for a signature and a stray NUL. */
const PROBE_BYTES = 8_192;

/**
 * Describes the file's format when it is not text, or null when it reads as
 * text. Detection is a signature match first — so the message can name the
 * format — then a NUL byte, which no UTF-8 text file contains.
 */
export function describeBinary(buffer: Buffer): string | null {
  const probe = buffer.subarray(0, PROBE_BYTES);
  for (const [name, signature] of SIGNATURES) {
    if (signature.every((byte, index) => probe[index] === byte)) return name;
  }
  // A WebP is "RIFF????WEBP"; the four size bytes sit between the two tags.
  if (
    probe.subarray(0, 4).toString("latin1") === "RIFF" &&
    probe.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "a WebP image";
  }
  return probe.includes(0) ? "a binary file" : null;
}

export function describeSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
