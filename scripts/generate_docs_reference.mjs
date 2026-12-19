import fs from "node:fs";

const metadataPath = "dash_file_uploader/metadata.json";
const referencePath = "docs/reference/component_props.rst";

if (!fs.existsSync(metadataPath)) {
  throw new Error(`Missing component metadata: ${metadataPath}`);
}

const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
const component = metadata["src/lib/components/FileUploader.react.js"];
if (!component) {
  throw new Error("FileUploader metadata was not found");
}

const lines = [
  "Component props",
  "===============",
  "",
  "Generated from the Dash component metadata during the build.",
  "",
  ".. list-table::",
  "   :header-rows: 1",
  "   :widths: 18 22 60",
  "",
  "   * - Property",
  "     - Type",
  "     - Description",
];

for (const [name, prop] of Object.entries(component.props)) {
  if (name === "setProps") {
    continue;
  }
  const typeName = prop.type?.name || "unknown";
  const description = prop.description?.trim() || "No description provided.";
  lines.push(
    `   * - \`\`${name}\`\``,
    `     - \`\`${typeName}\`\``,
    `     - ${description}`,
  );
}

fs.mkdirSync("docs/reference", { recursive: true });
fs.writeFileSync(referencePath, `${lines.join("\n")}\n`);
