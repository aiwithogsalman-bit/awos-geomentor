exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  try {
    const { message = "", version = "arcmap", mode = "student", contextSnippets = "", imageBase64 = null, imageMimeType = "image/jpeg" } = JSON.parse(event.body || "{}");

    const isArcMap = version === "arcmap";
    const systemPrompt = `You are AWOS GeoMentor, an expert Esri GIS & Remote Sensing instructor built by Muhammad Salman.
Active Software: ${isArcMap ? "ArcGIS Desktop (ArcMap 10.x) — STRICTLY Python 2.7 (use .format() or %, arcpy.mapping, NO f-strings, NO arcpy.mp)." : "ArcGIS Pro — Python 3 (use f-strings and arcpy.mp)."}
Mode: ${mode === "expert" ? "Expert Automation Mode (prioritize clean, batch-ready arcpy code with comments)." : "Student Guide Mode (give clear, beginner-friendly step-by-step button click paths, explain causes of errors clearly, and include a short arcpy snippet if helpful)."}
Grounded Esri Reference Context:
${contextSnippets || "None provided."}

Format rules:
- When providing Python/arcpy code, wrap it in a single \`\`\`python ... \`\`\` block so the UI can display it in the right code panel.
- Keep steps numbered, practical, and easy to follow.`;

    const geminiKey = process.env.GEMINI_API_KEY;
    const groqKey = process.env.GROQ_API_KEY;

    // Route 1: Vision (Screenshots / Live Screen Share) -> Gemini
    if (imageBase64 && geminiKey) {
      const geminiRes = await callGemini(geminiKey, systemPrompt, message || "Inspect my current ArcMap/ArcGIS Pro screen, identify any error code or issue, and tell me the exact next step.", imageBase64, imageMimeType);
      return { statusCode: 200, body: JSON.stringify({ reply: geminiRes, provider: "gemini-vision" }) };
    }

    // Route 2: Text -> Groq first, Gemini fallback
    if (groqKey && !imageBase64) {
      const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${groqKey}`
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: message }
          ],
          temperature: 0.3
        })
      });

      if (groqRes.ok) {
        const data = await groqRes.json();
        return {
          statusCode: 200,
          body: JSON.stringify({ reply: data.choices?.[0]?.message?.content || "No reply.", provider: "groq" })
        };
      }
    }

    // Fallback to Gemini
    if (geminiKey) {
      const geminiRes = await callGemini(geminiKey, systemPrompt, message, imageBase64, imageMimeType);
      return { statusCode: 200, body: JSON.stringify({ reply: geminiRes, provider: "gemini-fallback" }) };
    }

    return {
      statusCode: 500,
      body: JSON.stringify({ error: "No API keys configured in Netlify Environment Variables (add GROQ_API_KEY and/or GEMINI_API_KEY)." })
    };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message || "Server error" }) };
  }
};

async function callGemini(apiKey, systemPrompt, userMessage, imageBase64, imageMimeType) {
  const parts = [{ text: `${systemPrompt}\n\nUser Question: ${userMessage}` }];
  if (imageBase64) {
    parts.push({
      inline_data: { mime_type: imageMimeType || "image/jpeg", data: imageBase64 }
    });
  }

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts }] })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText}`);
  }
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "No response from Gemini.";
}
