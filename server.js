import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import db, { initDb } from "./db.js";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 4000);

// CORS_ORIGIN can be:
// - "*" to allow all
// - a single origin, e.g. "http://localhost:5500"
// - a comma-separated list, e.g. "http://localhost:5500,https://your-site.github.io"
const CORS_ORIGIN_RAW = String(process.env.CORS_ORIGIN || "*").trim();
const ALLOW_ALL = CORS_ORIGIN_RAW === "*";
const ALLOWED_ORIGINS = ALLOW_ALL
    ? []
    : CORS_ORIGIN_RAW
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

app.use(
    cors({
        origin: (origin, cb) => {
            // Non-browser requests (curl/postman) have no origin
            if (!origin) return cb(null, true);
            if (ALLOW_ALL) return cb(null, true);
            if (ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
            return cb(new Error(`CORS blocked for origin: ${origin}`));
        },
        methods: ["GET", "POST", "OPTIONS"],
        allowedHeaders: ["Content-Type"],
    })
);

// Preflight
app.options("*", cors());

app.use(express.json({ limit: "200kb" }));
app.use(express.urlencoded({ extended: false }));

initDb();

function nowIso() {
    return new Date().toISOString();
}

function makeOtp() {
    return String(Math.floor(100000 + Math.random() * 900000));
}

function isValidEmail(email) {
    return /^\S+@\S+\.\S+$/.test(String(email || "").trim());
}

function isValidOtp(otp) {
    return /^\d{6}$/.test(String(otp || "").trim());
}

function cleanStr(v) {
    return String(v || "").trim();
}

function cleanEmail(v) {
    return cleanStr(v).toLowerCase();
}

// ----- Health -----
app.get("/api/health", (req, res) => {
    res.json({ ok: true, time: nowIso() });
});

// ----- Step A: Request OTP -----
app.post("/api/auth/request-otp", (req, res) => {
    const fullName = cleanStr(req.body?.fullName);
    const phone = cleanStr(req.body?.phone);
    const email = cleanEmail(req.body?.email);
    const password = String(req.body?.password || "");
    const role = cleanStr(req.body?.role);
    const track = cleanStr(req.body?.track);
    const location = cleanStr(req.body?.location);
    const experience = cleanStr(req.body?.experience);

    if (!fullName || !phone || !email || !password || !role || !track || !location || !experience) {
        return res.status(400).json({ error: "Missing required fields." });
    }
    if (!isValidEmail(email)) {
        return res.status(400).json({ error: "Invalid email address." });
    }
    if (password.length < 8) {
        return res.status(400).json({ error: "Password must be at least 8 characters." });
    }

    db.get("SELECT id FROM users WHERE email = ?", [email], (err, row) => {
        if (err) return res.status(500).json({ error: "Database error." });
        if (row) return res.status(409).json({ error: "Email already registered." });

        const otp = makeOtp();
        const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

        const payload = JSON.stringify({
            fullName,
            phone,
            email,
            password,
            role,
            track,
            location,
            experience,
        });

        db.run(
            `INSERT INTO otps(email, otp, payload, expiresAt)
       VALUES(?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET otp=excluded.otp, payload=excluded.payload, expiresAt=excluded.expiresAt`,
            [email, otp, payload, expiresAt],
            (e2) => {
                if (e2) return res.status(500).json({ error: "Database error." });

                // Demo behavior: return OTP in response. In real world: email it.
                return res.json({ ok: true, otp, expiresAt });
            }
        );
    });
});

// ----- Step B: Verify OTP + create user -----
app.post("/api/auth/verify-otp", async (req, res) => {
    const email = cleanEmail(req.body?.email);
    const otp = cleanStr(req.body?.otp);

    if (!email || !otp) {
        return res.status(400).json({ error: "Email and OTP required." });
    }
    if (!isValidEmail(email)) {
        return res.status(400).json({ error: "Invalid email address." });
    }
    if (!isValidOtp(otp)) {
        return res.status(400).json({ error: "OTP must be 6 digits." });
    }

    db.get("SELECT * FROM otps WHERE email = ?", [email], async (err, row) => {
        if (err) return res.status(500).json({ error: "Database error." });
        if (!row) return res.status(400).json({ error: "No OTP request found for that email." });
        if (Date.now() > row.expiresAt) return res.status(400).json({ error: "OTP expired. Request a new one." });
        if (otp !== row.otp) return res.status(400).json({ error: "Invalid OTP." });

        let payload;
        try {
            payload = JSON.parse(row.payload);
        } catch {
            return res.status(500).json({ error: "Corrupt OTP payload." });
        }

        try {
            const passwordHash = await bcrypt.hash(String(payload.password || ""), 10);

            db.run(
                `INSERT INTO users(fullName, phone, email, passwordHash, role, track, location, experience, createdAt)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    cleanStr(payload.fullName),
                    cleanStr(payload.phone),
                    cleanEmail(payload.email),
                    passwordHash,
                    cleanStr(payload.role),
                    cleanStr(payload.track),
                    cleanStr(payload.location),
                    cleanStr(payload.experience),
                    nowIso(),
                ],
                (e2) => {
                    if (e2) return res.status(500).json({ error: "Could not create user." });

                    db.run("DELETE FROM otps WHERE email = ?", [email], () => {
                        return res.json({ ok: true });
                    });
                }
            );
        } catch {
            return res.status(500).json({ error: "Server error." });
        }
    });
});

// ----- Login -----
app.post("/api/auth/login", (req, res) => {
    const email = cleanEmail(req.body?.email);
    const password = String(req.body?.password || "");

    if (!email || !password) {
        return res.status(400).json({ error: "Email and password required." });
    }
    if (!isValidEmail(email)) {
        return res.status(400).json({ error: "Invalid email address." });
    }

    db.get(
        "SELECT id, fullName, email, passwordHash, track FROM users WHERE email = ?",
        [email],
        async (err, row) => {
            if (err) return res.status(500).json({ error: "Database error." });
            if (!row) return res.status(401).json({ error: "Invalid credentials." });

            const ok = await bcrypt.compare(password, row.passwordHash);
            if (!ok) return res.status(401).json({ error: "Invalid credentials." });

            return res.json({
                ok: true,
                user: { id: row.id, fullName: row.fullName, email: row.email, track: row.track },
            });
        }
    );
});

// ----- Error handler (helps with CORS/debug) -----
app.use((err, req, res, next) => {
    if (String(err?.message || "").startsWith("CORS blocked")) {
        return res.status(403).json({ error: err.message });
    }
    return res.status(500).json({ error: "Server error." });
});

app.listen(PORT, () => {
    console.log(`API listening on http://localhost:${PORT}`);
    if (ALLOW_ALL) {
        console.log("CORS: allowing all origins (*)");
    } else {
        console.log(`CORS: allowed origins: ${ALLOWED_ORIGINS.join(", ") || "(none)"}`);
    }
});