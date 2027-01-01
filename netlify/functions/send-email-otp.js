import crypto from "node:crypto";
import admin from "firebase-admin";

const ALLOWED_ORIGINS = new Set([
  "https://rmsafepark.com",
  "https://www.rmsafepark.com",
  "https://rmsafepark.netlify.app"
]);
const COLLECTION = "rmsafepark_email_otp_challenges";

function corsHeaders(origin) {
  const allowed = ALLOWED_ORIGINS.has(origin) ? origin : "https://rmsafepark.com";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json"
  };
}
function response(statusCode, body, origin) {
  return { statusCode, headers: corsHeaders(origin), body: JSON.stringify(body) };
}
function getDb() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error("Firebase service account configuration is missing.");
    const serviceAccount = JSON.parse(raw);
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }
  return admin.firestore();
}
function emailId(email) {
  return crypto.createHash("sha256").update(email).digest("hex");
}
function otpHash(email, otp) {
  return crypto.createHash("sha256").update(`${email}:${otp}:${process.env.OTP_PEPPER || process.env.RESEND_API_KEY}`).digest("hex");
}
function cleanEmail(value) {
  return String(value || "").trim().toLowerCase();
}

export const handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || "";
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: corsHeaders(origin), body: "" };
  if (event.httpMethod !== "POST") return response(405, { success: false, message: "Method not allowed." }, origin);

  try {
    const { email: rawEmail, phone } = JSON.parse(event.body || "{}");
    const email = cleanEmail(rawEmail);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{10}$/.test(String(phone || ""))) {
      return response(400, { success: false, message: "Enter a valid email and 10-digit mobile number." }, origin);
    }
    if (!process.env.RESEND_API_KEY) {
      return response(500, { success: false, message: "Email service is not configured." }, origin);
    }

    const db = getDb();
    const ref = db.collection(COLLECTION).doc(emailId(email));
    const now = Date.now();
    const code = String(crypto.randomInt(100000, 1000000));
    const hash = otpHash(email, code);

    const check = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const old = snap.exists ? snap.data() : {};
      const lastSent = old.lastSentAt?.toMillis ? old.lastSentAt.toMillis() : 0;
      const recent = Array.isArray(old.sentAtList) ? old.sentAtList.filter(x => now - x < 30 * 60 * 1000) : [];
      if (lastSent && now - lastSent < 60 * 1000) return { blocked: true, reason: "Please wait 60 seconds before requesting another OTP." };
      if (recent.length >= 5) return { blocked: true, reason: "OTP request limit reached. Please try again after 30 minutes." };

      tx.set(ref, {
        email,
        phone: String(phone),
        otpHash: hash,
        createdAt: admin.firestore.Timestamp.fromMillis(now),
        expiresAt: admin.firestore.Timestamp.fromMillis(now + 10 * 60 * 1000),
        lastSentAt: admin.firestore.Timestamp.fromMillis(now),
        sentAtList: [...recent, now],
        attempts: 0,
        verified: false
      }, { merge: true });
      return { blocked: false };
    });

    if (check.blocked) return response(429, { success: false, message: check.reason }, origin);

    const mail = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || "RMSafePark <otp@send.rmsafepark.com>",
        to: [email],
        subject: "Your RMSafePark verification code",
        text: `Your RMSafePark email verification code is ${code}. It expires in 10 minutes. Do not share this code with anyone.`,
        html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px"><h2 style="color:#12345a">RMSafePark Email Verification</h2><p>Your one-time verification code is:</p><div style="font-size:30px;font-weight:bold;letter-spacing:8px;padding:14px;background:#f3f6fa;text-align:center;border-radius:8px">${code}</div><p>This code expires in <b>10 minutes</b>. Do not share it with anyone.</p><p style="color:#6b7280;font-size:12px">If you did not request this code, you can ignore this email.</p></div>`
      })
    });

    if (!mail.ok) {
      const errText = await mail.text();
      await ref.set({ otpHash: admin.firestore.FieldValue.delete(), sendFailedAt: admin.firestore.Timestamp.now() }, { merge: true });
      console.error("Resend API error:", errText);
      return response(502, { success: false, message: "Email delivery failed. Please try again later." }, origin);
    }
    return response(200, { success: true, message: "Verification code sent." }, origin);
  } catch (error) {
    console.error("send-email-otp error:", error);
    return response(500, { success: false, message: "Unable to send verification email." }, origin);
  }
};
