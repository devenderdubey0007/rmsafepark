export const handler = async (event) => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store"
  };

  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: "Method not allowed" })
    };
  }

  try {
    const AUTH_ID = process.env.PLIVO_AUTH_ID;
    const AUTH_TOKEN = process.env.PLIVO_AUTH_TOKEN;
    const ENDPOINT_USERNAME = "rmsafepark178500953903932";

    if (!AUTH_ID || !AUTH_TOKEN) {
      throw new Error("Plivo credentials missing");
    }

    const now = Math.floor(Date.now() / 1000);

    const response = await fetch(
      `https://api.plivo.com/v1/Account/${AUTH_ID}/JWT/Token/`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization:
            "Basic " +
            Buffer.from(`${AUTH_ID}:${AUTH_TOKEN}`).toString("base64")
        },
        body: JSON.stringify({
          iss: AUTH_ID,
          sub: ENDPOINT_USERNAME,
          nbf: now,
          exp: now + 300,
          per: {
            voice: {
              incoming_allow: false,
              outgoing_allow: true
            }
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return {
        statusCode: 502,
        headers,
        body: JSON.stringify({ error: "Plivo token generation failed" })
      };
    }

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ token: data.token })
    };

  } catch (error) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: "Token service unavailable" })
    };
  }
};
