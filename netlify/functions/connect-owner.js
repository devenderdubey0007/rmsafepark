export const handler = async (event) => {
  const targetNumber = String(event.queryStringParameters?.target || "").replace(/\D/g, "");
  const VIRTUAL_NUMBER = process.env.PLIVO_VIRTUAL_NUMBER;

  if (!targetNumber) {
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/xml" },
      body: `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Speak language="hi-IN">Maaf kijiye, vehicle owner ka number uplabdh nahi hai.</Speak>
  <Hangup/>
</Response>`,
    };
  }

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/xml" },
    body: `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Speak language="hi-IN">Raghav Madhav Safe Park se aapki surakshit call connect ho rahi hai.</Speak>
  <Dial callerId="${VIRTUAL_NUMBER}" timeLimit="180">
    <Number>${targetNumber}</Number>
  </Dial>
</Response>`,
  };
};