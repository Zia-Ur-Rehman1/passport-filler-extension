require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const OpenAI = require('openai');
const cors = require('cors');

const app = express();
const PORT = 3000;
console.log("🚀 /extract-passport hit!");

app.use(cors());
app.use(bodyParser.json({ limit: '10mb' }));

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

// ========== ✅ Extract Passport Info Endpoint ==========
app.post('/extract-passport', async (req, res) => {
  const { image } = req.body;
  console.log("🖼️ Received image for passport extraction");

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `You are a document parser. The user is uploading a Pakistani passport.
Extract the following fields and return them as structured JSON:
{
  "first_name": "",
  "last_name": "",
  "full_name": "",
  "gender": "",
  "title": "",//If gender is "Male", select title as "Mr".
  "date_of_birth": "",
  "nationality": "Pakistani",
  "cnic": "",// This is the citizenship/national ID number
  "place_of_birth": "",
  "father_name": "",
  "passport_number": "",
  "date_of_issue": "",
  "date_of_expiry": "",
  "phone": "+92 300 1607055",
  "email": "hasnaintravelandtours@gmail.com"

}

Only return JSON. Do not guess missing fields.`
            },
            {
              type: "image_url",
              image_url: {
                url: `data:image/jpeg;base64,${image}`
              }
            }
          ]
        }
      ],
      max_tokens: 500,
      temperature: 0.1
    });

    const text = response.choices[0].message.content;
    console.log("📦 Raw response from OpenAI:\n", text);

    // Try to parse JSON from OpenAI response
    let data;
    try {
      // Remove Markdown code block if present
      let cleaned = text.trim();
      if (cleaned.startsWith('```')) {
        cleaned = cleaned.replace(/^```[a-zA-Z]*\n?/, '').replace(/```$/, '').trim();
      }
      data = JSON.parse(cleaned);
    } catch (err) {
      console.error("Failed to parse JSON from OpenAI:", text);
      return res.status(500).json({ error: "Invalid response from OpenAI" });
    }

    res.json(data);
  } catch (err) {
    console.error("Error extracting passport info:", err);
    res.status(500).json({ error: "Failed to extract passport info" });
  }
});

// ========== ✅ Map Form Fields with OpenAI ==========
app.post('/map-fields', async (req, res) => {
  const { formFields, passportData = {} } = req.body;
  console.log("🧾 Mapping fields...");
  console.log("Form Fields Received:", formFields);
  console.log("Passport Data Received:", passportData);

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "user",
          content: `
You are an expert AI assistant that helps fill out dynamic web forms using structured data such as a scanned passport, ID, or customer profile.

The form structure may contain various types of input fields, including:
- Text inputs (e.g., name, address)
- Dropdown/select fields (e.g., gender, nationality)
- Checkboxes, radio buttons
- Search or autocomplete fields

Your goal:
1. Match fields from the input data to corresponding form fields using all available metadata (label, id, name, placeholder, type).
2. For dropdowns, map the value from the input data to the correct **option value** or **index**.
   - Normalize values before comparing (e.g., "F" = "Female", "M" = "Male").
3. If a form field is dependent on another (e.g., Title depends on Gender), fill accordingly.
   - If gender is "Male", select title as "Mr".
   - If gender is "Female", select title as "Ms" or "Mrs" depending on context.
4. Only return matches when you are confident the data corresponds to the form field.
5. The form may be partially complete or contain non-matching fields. Ignore those.

Here is the structured user data (e.g., passport or profile):
${JSON.stringify(passportData, null, 2)}

Here are the available form fields:
${JSON.stringify(formFields, null, 2)}


✅ Output a clean JSON mapping of input **IDs** to the correct **values**:
- For dropdowns: return the exact match string or index from the options.
- For checkboxes/radios: return boolean or value.
- For freeform inputs: return the parsed string.

🧠 Example:
{
  "full_name_input_id": "Parveen Akhtar",
  "gender_dropdown_id": "Female",
  "nationality_select_id": "PAKISTANI",
  "title_dropdown_id": "Ms"
}

Only return valid matches where confident.
`        }
      ],
      max_tokens: 1000,
      temperature: 0.2
    });

    const mappingText = response.choices[0].message.content;
    console.log("🧠 GPT Field Mapping:\n", mappingText);

    let mapping;
    try {
    let cleaned = mappingText.trim();
      if (cleaned.startsWith('```')) {
        cleaned = cleaned.replace(/^```[a-zA-Z]*\n?/, '').replace(/```$/, '').trim();
      }
      mapping = JSON.parse(cleaned);
    } catch (err) {
      console.error("Invalid JSON from OpenAI:", mappingText);
      return res.status(500).json({ error: "OpenAI did not return valid JSON" });
    }

    res.json(mapping);
  } catch (err) {
    console.error("Field mapping error:", err);
    res.status(500).json({ error: "Field mapping failed" });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});