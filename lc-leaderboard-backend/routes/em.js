const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();
const DATA_DIR = path.join(__dirname, "../em-api/data");

fs.readdirSync(DATA_DIR).forEach((file) => {
  if (file.endsWith(".json")) {
    const routeName = file.replace("_updates.json", "").replace(".json", "");
    const filePath = path.join(DATA_DIR, file);

    router.get(`/${routeName}`, (req, res) => {
      try {
        const data = fs.readFileSync(filePath, "utf8");
        res.json(JSON.parse(data));
      } catch (error) {
        console.error(`Error reading ${file}:`, error);
        res.status(500).json({ message: `Error reading ${file}` });
      }
    });

    console.log(`✔ Registered route: /em/${routeName} -> ${file}`);
  }
});

module.exports = router;
