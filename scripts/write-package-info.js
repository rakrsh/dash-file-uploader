const fs = require("node:fs");

const source = JSON.parse(fs.readFileSync("package-info.json", "utf8"));
fs.writeFileSync(
  "dash_file_uploader/package-info.json",
  `${JSON.stringify(source, null, 2)}\n`
);
