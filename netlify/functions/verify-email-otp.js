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
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
  }
  return admin.firestore();
}
function emailId(email) {
  return crypto.createHash("sha256").update(email).digest("hex");
}
function otpHash(email, otp) {
  return crypto.createHash("sha256").update(`${email}:${otp}:${process.env.OTP_PEPPER || process.env.RESEND_API_KEY}`).digest("hex");
}

export const handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || "";
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: corsHeaders(origin), body: "" };
  if (event.httpMethod !== "POST") return response(405, { success: false, message: "Method not allowed." }, origin);

  try {
    const body = JSON.parse(event.body || "{}");
    const email = String(body.email || "").trim().toLowerCase();
    const otp = String(body.otp || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(otp)) {
      return response(400, { success: false, message: "Enter a valid email and 6-digit OTP." }, origin);
    }

    const db = getDb();
    const ref = db.collection(COLLECTION).doc(emailId(email));
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { ok: false, status: 400, message: "No active OTP request. Please request a new code." };
      const data = snap.data();
      if (data.verified === true) return { ok: true };
      const expires = data.expiresAt?.toMillis ? data.expiresAt.toMillis() : 0;
      if (!expires || Date.now() > expires) {
        tx.set(ref, { otpHash: admin.firestore.FieldValue.delete() }, { merge: true });
        return { ok: false, status: 400, message: "OTP expired. Please request a new code." };
      }
      const attempts = Number(data.attempts || 0);
      if (attempts >= 5) {
        tx.set(ref, { otpHash: admin.firestore.FieldValue.delete() }, { merge: true });
        return { ok: false, status: 429, message: "Too many incorrect attempts. Request a new OTP later." };
      }
      const expected = String(data.otpHash || "");
      const actual = otpHash(email, otp);
      const match = expected.length === actual.length &&
        crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
      if (!match) {
        tx.set(ref, { attempts: attempts + 1 }, { merge: true });
        return { ok: false, status: 400, message: "Incorrect OTP. Please check and try again." };
      }
      tx.set(ref, {
        verified: true,
        verifiedAt: admin.firestore.Timestamp.now(),
        otpHash: admin.firestore.FieldValue.delete()
      }, { merge: true });
      return { ok: true };
    });

    if (!result.ok) return response(result.status, { success: false, message: result.message }, origin);
    return response(200, { success: true, emailVerified: true, message: "Email verified." }, origin);
  } catch (error) {
    console.error("verify-email-otp error:", error);
    return response(500, { success: false, message: "Unable to verify email OTP." }, origin);
  }
};
