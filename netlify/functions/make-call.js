export const handler = async (event) => {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };

  // CORS Preflight check
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 200, headers, body: "" };
  }

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers, body: JSON.stringify({ error: "Method Not Allowed" }) };
  }

  try {
    const body = JSON.parse(event.body || "{}");

    // Aapke index.html ke exact field names (callerPhone, targetPhone)
    const rawCaller = body.callerPhone || body.callerNumber;
    const rawTarget = body.targetPhone || body.ownerNumber;

    const formatNumber = (num) => {
      const digits = String(num || "").replace(/\D/g, "");
      if (digits.length === 10) return `91${digits}`;
      if (digits.length === 12 && digits.startsWith("91")) return digits;
      return null;
    };

    const cleanCaller = formatNumber(rawCaller);
    const cleanTarget = formatNumber(rawTarget);

    if (!cleanCaller || !cleanTarget) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: "Valid 10-digit Indian mobile number zaroori hai." }),
      };
    }

    const AUTH_ID = process.env.PLIVO_AUTH_ID;
    const AUTH_TOKEN = process.env.PLIVO_AUTH_TOKEN;
    const VIRTUAL_NUMBER = process.env.PLIVO_VIRTUAL_NUMBER; // e.g., 9180XXXXXXXX
    const SITE_URL = (process.env.SITE_URL || "https://rmsafepark.com").replace(/\/$/, "");

    if (!AUTH_ID || !AUTH_TOKEN || !VIRTUAL_NUMBER) {
      return {
        statusCode: 500,
        headers,
        body: JSON.stringify({ error: "Netlify Environment Variables (Plivo Keys) set nahi hain." }),
      };
    }

    const authHeader = "Basic " + Buffer.from(`${AUTH_ID}:${AUTH_TOKEN}`).toString("base64");
    const answerUrl = `${SITE_URL}/.netlify/functions/connect-owner?target=${cleanTarget}`;

    const response = await fetch(`https://api.plivo.com/v1/Account/${AUTH_ID}/Call/`, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: VIRTUAL_NUMBER,
        to: cleanCaller,
        answer_url: answerUrl,
        answer_method: "GET",
        time_limit: 180, // Max 3 minute call limit
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      return {
        statusCode: response.status,
        headers,
        body: JSON.stringify({ error: data.error || "Plivo call connect nahi ho saki." }),
      };
    }

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        success: true,
        message: "Aapke phone par masked call aa rahi hai. Uthate hi owner/family se jud jayegi.",
        request_uuid: data.request_uuid,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: "Server error: " + err.message }),
    };
  }
};