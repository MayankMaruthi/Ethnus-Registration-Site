import sqlite3 from "sqlite3";

const db = new sqlite3.Database("./data.sqlite");

export function initDb() {
    db.serialize(() => {
        db.run(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fullName TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        passwordHash TEXT NOT NULL,
        role TEXT NOT NULL,
        track TEXT NOT NULL,
        location TEXT NOT NULL,
        experience TEXT NOT NULL,
        createdAt TEXT NOT NULL
      )
    `);

        db.run(`
      CREATE TABLE IF NOT EXISTS otps (
        email TEXT PRIMARY KEY,
        otp TEXT NOT NULL,
        payload TEXT NOT NULL,
        expiresAt INTEGER NOT NULL
      )
    `);
    });
}

export default db;