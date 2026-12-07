const express = require("express");
const router = express.Router();

// The LeetCode API (alfa) runs in its own container; set LC_API_URL to reach it.
const LC_API_URL = process.env.LC_API_URL || "http://localhost:3001";
const LC_USER = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,39}$/;
const lcApi = (user, suffix = "") =>
  `${LC_API_URL}/${encodeURIComponent(user)}${suffix}`;

module.exports = (pool, cache) => {
  const fetchProblems = async (leetcodeUsername, cache) => {
    if (!leetcodeUsername) {
      console.error("fetchProblems called with undefined leetcodeUsername");
      return {
        count: 0,
        submission: [],
      };
    }

    try {
      const cachedData = cache.get(`${leetcodeUsername}_ac`);
      if (cachedData) {
        return {
          count: Math.min(cachedData.count, 5),
          submission: cachedData.submission.slice(0, 5),
        };
      }

      const response = await fetch(
        lcApi(leetcodeUsername, "/acSubmission"),
      );
      const data = await response.json();

      const limitedData = {
        count: Math.min(data.count, 5),
        submission: data.submission.slice(0, 5),
      };

      cache.set(`${leetcodeUsername}_ac`, limitedData);

      return limitedData;
    } catch (error) {
      console.error("Error fetching LeetCode problems:", error);
      return {
        count: 0,
        submission: [],
      };
    }
  };
  router.get("/leetcode-stats", async (req, res) => {
    const discordUsername = req.headers["discord-username"];

    if (!discordUsername) {
      return res.status(400).json({ message: "Discord username is required" });
    }

    try {
      // Query the database to get the corresponding LeetCode username
      const result = await pool.query(
        "SELECT leetcode_username FROM account_owner WHERE discord_username = $1",
        [discordUsername],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ message: "LeetCode username not found" });
      }

      const leetcodeUsername = result.rows[0].leetcode_username;

      // Check cache for data
      const cachedData = cache.get(leetcodeUsername);
      if (cachedData) {
        return res.json(cachedData); // Return cached data
      }

      // Fetch data from external LeetCode API
      const response = await fetch(lcApi(leetcodeUsername));
      const data = await response.json();

      // Cache the response
      cache.set(leetcodeUsername, data);

      res.json(data);
    } catch (error) {
      console.error("Error fetching LeetCode stats:", error);
      res.status(500).json({ message: "Error fetching LeetCode stats" });
    }
  });

  router.get("/discord_lookup", async (req, res) => {
    const discordUsername = req.headers["discord-username"];
    if (!discordUsername) {
      return res
        .status(400)
        .json({ message: "Discord username header is required" });
    }

    try {
      const result = await pool.query(
        "SELECT username FROM users WHERE LOWER(discord_name) = LOWER($1)",
        [discordUsername],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          message:
            "LeetCode username not found for the provided Discord username",
        });
      }

      const leetcodeUsername = result.rows[0].username;
      const cachedData = cache.get(leetcodeUsername);
      if (cachedData) {
        if (!cachedData["message"]) {
          cachedData.cache = "true";
          return res.json(cachedData);
        }
      }

      const response = await fetch(lcApi(leetcodeUsername));
      const data = await response.json();
      const localrankResult = await pool.query(
        `SELECT ranking FROM (SELECT user_id, points, RANK() OVER (ORDER BY points DESC) AS ranking FROM points) ranked_points JOIN users ON ranked_points.user_id = users.id WHERE LOWER(users.username) = LOWER($1);`,
        [leetcodeUsername],
      );
      const localRank = localrankResult.rows.length
        ? localrankResult.rows[0].ranking
        : -1;

      const winsResult = await pool.query(
        `SELECT wins FROM points WHERE user_id = (SELECT id FROM users WHERE LOWER(username) = LOWER($1));`,
        [leetcodeUsername],
      );
      const pointsResult = await pool.query(
        `SELECT points FROM points WHERE user_id = (SELECT id FROM users WHERE LOWER(username) = LOWER($1));`,
        [leetcodeUsername],
      );
      const points = pointsResult.rows.length ? pointsResult.rows[0].points : 0;
      const wins =
        winsResult.rows.length && winsResult.rows[0].wins
          ? winsResult.rows[0].wins
          : 0;

      const problems = await fetchProblems(leetcodeUsername, cache);

      const result_json = {
        discord_username: discordUsername,
        leetcode_username: data.username,
        ranking: data.ranking,
        local_ranking: localRank,
        points: points,
        wins,
        avatar: data.avatar,
        problems,
      };

      cache.set(discordUsername, result_json);
      res.json(result_json);
    } catch (error) {
      console.error("Error fetching LeetCode stats:", error);
      res.status(500).json({ message: "Error fetching LeetCode stats" });
    }
  });

  router.get("/leetcode_lookup", async (req, res) => {
    const leetcodeUsername = req.headers["leetcode-username"];
    if (!leetcodeUsername || !LC_USER.test(leetcodeUsername)) {
      return res
        .status(400)
        .json({ message: "Valid LeetCode username header is required" });
    }

    try {
      const cachedData = cache.get(leetcodeUsername);
      if (cachedData) {
        if (!cachedData["message"]) {
          cachedData.cache = "true";
          return res.json(cachedData);
        }
      }

      const result = await pool.query(
        "SELECT discord_name FROM users WHERE LOWER(username) = LOWER($1)",
        [leetcodeUsername],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          message:
            "Discord username not found for the provided LeetCode username",
        });
      }
      const discordUsername = result.rows[0].discord_name;
      const response = await fetch(lcApi(leetcodeUsername));
      const data = await response.json();

      const localrankResult = await pool.query(
        `SELECT ranking FROM (SELECT user_id, points, RANK() OVER (ORDER BY points DESC) AS ranking FROM points) ranked_points JOIN users ON ranked_points.user_id = users.id WHERE LOWER(users.username) = LOWER($1);`,
        [leetcodeUsername],
      );
      const localRank = localrankResult.rows.length
        ? localrankResult.rows[0].ranking
        : -1;

      const winsResult = await pool.query(
        `SELECT wins FROM points WHERE user_id = (SELECT id FROM users WHERE LOWER(username) = LOWER($1));`,
        [leetcodeUsername],
      );
      const wins =
        winsResult.rows.length && winsResult.rows[0].wins
          ? winsResult.rows[0].wins
          : 0;

      const pointsResult = await pool.query(
        `SELECT points FROM points WHERE user_id = (SELECT id FROM users WHERE LOWER(username) = LOWER($1));`,
        [leetcodeUsername],
      );
      const points = pointsResult.rows.length ? pointsResult.rows[0].points : 0;

      const problems = await fetchProblems(leetcodeUsername, cache);

      const result_json = {
        discord_username: discordUsername,
        leetcode_username: data.username,
        ranking: data.ranking,
        local_ranking: localRank,
        points: points,
        wins,
        avatar: data.avatar,
        problems,
      };

      cache.set(leetcodeUsername, result_json);
      res.json(result_json);
    } catch (error) {
      console.error("Error fetching LeetCode stats:", error);
      res.status(500).json({ message: "Error fetching LeetCode stats" });
    }
  });

  router.get("/leetcode_ac", async (req, res) => {
    const leetcodeUsername = req.headers["leetcode-username"];

    if (!leetcodeUsername || !LC_USER.test(leetcodeUsername)) {
      return res
        .status(400)
        .json({ message: "Valid LeetCode username header is required" });
    }

    try {
      // Check cache for data
      const cachedData = cache.get(`${leetcodeUsername}_ac`);
      if (cachedData) {
        return res.json(cachedData); // Return cached data
      }

      // Fetch LeetCode stats from external API
      const response = await fetch(
        lcApi(leetcodeUsername, "/acSubmission"),
      );
      const data = await response.json();
      if (!response.ok) {
        return res.status(502).json({ message: "Error fetching LeetCode stats" });
      }

      // Cache the response
      cache.set(`${leetcodeUsername}_ac`, data);

      // Send the data response
      res.json(data);
    } catch (error) {
      console.error("Error fetching LeetCode stats:", error);
      res.status(500).json({ message: "Error fetching LeetCode stats" });
    }
  });

  return router;
};
