import { cpSync, copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(root, "dist");

mkdirSync(output, { recursive: true });

copyFileSync(resolve(root, "index.html"), resolve(output, "index.html"));

for (const file of ["manifest.webmanifest", "sw.js"]) {
  copyFileSync(resolve(root, file), resolve(output, file));
}

for (const file of ["leaveform.html", "cospleaveform.html", "palawan-seal.jpg", "codh-hospital-logo.png"]) {
  copyFileSync(resolve(root, file), resolve(output, file));
}

mkdirSync(resolve(output, "assets"), { recursive: true });
copyFileSync(
  resolve(root, "assets", "csc-leave-template.xlsx"),
  resolve(output, "assets", "csc-leave-template.xlsx")
);

const browserRuntimeFiles = [
  ["@tailwindcss/browser/dist/index.global.js", "tailwind.js"],
  ["react/umd/react.production.min.js", "react.js"],
  ["react-dom/umd/react-dom.production.min.js", "react-dom.js"],
  ["@babel/standalone/babel.min.js", "babel.js"],
  ["jszip/dist/jszip.min.js", "jszip.js"],
];

for (const [source, fileName] of browserRuntimeFiles) {
  const destination = resolve(output, "vendor", fileName);
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(resolve(root, "node_modules", source), destination);
}

cpSync(resolve(root, "icons"), resolve(output, "icons"), { recursive: true });

console.log("Built static app into dist/.");
