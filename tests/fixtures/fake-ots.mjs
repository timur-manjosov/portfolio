#!/usr/bin/env node
// Offline stand-in for the `ots` client (tools/check-ledger.mjs, OTS_BIN).
// Writes proofs in the real serialisation (checked against the Python
// library opentimestamps 0.5.0): magic, version 1, SHA-256, the digest, one
// attestation. FAKE_OTS selects the behaviour:
//   ok (default)  stamp → pending proof; upgrade → unchanged (still pending)
//   confirm       upgrade → proof with a Bitcoin block header attestation
//   fail          every command fails like an unreachable calendar
//   wrong         stamp → a proof for other bytes
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";

const MAGIC = "004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294";
const PENDING =
  "0083dfe30d2ef90c8e2e2d68747470733a2f2f616c6963652e6274632e63616c656e6461722e6f70656e74696d657374616d70732e6f7267";
const BITCOIN = "000588960d73d7190103c09338";
const mode = process.env.FAKE_OTS || "ok";
const [command, file] = process.argv.slice(2);
const proof = (digest, att) => Buffer.from(`${MAGIC}0108${digest}${att}`, "hex");

if (mode === "fail") {
  console.error("Failed to create timestamp: no calendar replied");
  process.exit(1);
}
if (command === "stamp") {
  const bytes = readFileSync(file);
  const digest = createHash("sha256")
    .update(mode === "wrong" ? Buffer.concat([bytes, Buffer.from("x")]) : bytes)
    .digest("hex");
  writeFileSync(`${file}.ots`, proof(digest, PENDING));
} else if (command === "upgrade") {
  const old = readFileSync(file);
  renameSync(file, `${file}.bak`);
  const digest = old.subarray(33, 65).toString("hex");
  writeFileSync(file, mode === "confirm" ? proof(digest, BITCOIN) : old);
  if (mode !== "confirm") console.error("Pending confirmation in Bitcoin blockchain");
} else {
  console.error(`fake-ots: unknown command ${command}`);
  process.exit(2);
}
