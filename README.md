# 🛂 AI-Powered Passport Autofill Chrome Extension

This Chrome Extension extracts structured data from a **Pakistani passport image** using **OpenAI GPT-4o (vision + reasoning)** and auto-fills forms on the active tab.

> Combines a local Node.js/Express backend (OpenAI calls) with a Chrome extension (popup + background + content script) that scrapes form fields and injects mapped values.

---

## 📌 Quick links
- Diagram: `passport_autofill_flow.png` (place in repo root)
- Backend: `server/` (Express)
- Extension: `extension/` (`manifest.json`, `background.js`, `upload.html`, `content.js`)

---

## 📊 Architecture Diagram

```mermaid
flowchart TD
    U[User clicks extension icon] --> P[Popup: upload.html opens]
    P --> I[User uploads passport image - converted to base64]
    I --> B[Background script receives message]
    B --> BE1[Backend /extract-passport - GPT-4o Vision extracts JSON]
    BE1 --> B
    B --> CS[Inject content script - scrape form fields]
    CS --> B
    B --> BE2[Backend /map-fields - map passport JSON to form fields]
    BE2 --> B
    B --> F[Inject script - auto-fill form fields on page]
    F --> U[Form filled successfully]
```

---

## 🧩 Overall flow (short)
1. User clicks extension icon → popup (`upload.html`) opens.  
2. User uploads passport image → converted to base64.  
3. Popup sends `{ type: 'extract-passport', base64Image, tabId }` to background.  
4. Background calls `POST /extract-passport` → GPT-4o extracts JSON.  
5. Background injects a content script to **scrape form fields** from target page.  
6. Background calls `POST /map-fields` with scraped fields + passport JSON → GPT-4o returns `{ fieldId: value }`.  
7. Background injects script to **fill the fields** and trigger events.

---

## 🔧 Quickstart (dev)
1. Clone repo.  
2. Put `passport_autofill_flow.png` at repo root (for README).  
3. Start backend:
   ```bash
   cd server
   npm install
   OPENAI_API_KEY="sk-..." node index.js
   ```
4. Load extension in Chrome (Developer mode) from `extension/` folder.
5. Visit any form page, click the extension, upload passport image, click *Extract & Fill*.

---

## 🖥️ Backend (Express) — minimal example

`server/index.js`
```js
const express = require('express');
const bodyParser = require('body-parser');
const { OpenAI } = require('openai'); // pseudo-import: use official sdk
const app = express();
app.use(bodyParser.json({ limit: '10mb' }));
const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Example: extract passport fields from base64 image
app.post('/extract-passport', async (req, res) => {
  const { base64Image } = req.body;
  // build prompt asking GPT-4o Vision to return pure JSON with fields
  const prompt = `You are a document parser. Given the passport image (base64), extract fields as JSON: first_name, last_name, passport_number, date_of_birth, gender, place_of_birth. Return ONLY valid JSON.`;
  try {
    // call vision-capable model (pseudo)
    const aiResp = await client.responses.create({
      model: 'gpt-4o-mini-vision', // replace with your available model
      input: [
        { role: 'user', content: prompt },
        { role: 'user', content: base64Image } // attach image or use multimodal method per SDK
      ],
    });
    // extract and parse JSON from aiResp
    const parsed = JSON.parse(extractText(aiResp)); // implement extractText safely
    // attach defaults if needed
    parsed.email = parsed.email || "example@domain.com";
    parsed.phone = parsed.phone || "+92-300-0000000";
    res.json(parsed);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Extraction failed' });
  }
});

// Example: map scraped form fields to passport data
app.post('/map-fields', async (req, res) => {
  const { formFields, passportData } = req.body;
  const prompt = `You are an expert form-mapper. Given passport JSON ${JSON.stringify(passportData)} and page form fields ${JSON.stringify(formFields)}, return ONLY a JSON object mapping fieldId->value for confident matches.`;
  try {
    const aiResp = await client.responses.create({
      model: 'gpt-4o-mini',
      input: prompt,
    });
    const mapping = JSON.parse(extractText(aiResp));
    res.json(mapping);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Mapping failed' });
  }
});

app.listen(3000, ()=> console.log('Server running on http://localhost:3000'));
```
> `extractText(...)` is a small helper to safely get text from the OpenAI response and strip code fences.

---

## 🔌 Chrome extension — key files (examples)

### `extension/manifest.json` (v3)
```json
{
  "manifest_version": 3,
  "name": "Passport Autofill",
  "version": "0.1",
  "action": { "default_popup": "upload.html" },
  "permissions": ["storage","scripting","activeTab"],
  "background": { "service_worker": "background.js" },
  "host_permissions": ["<all_urls>"]
}
```

### `extension/background.js` (core orchestration)
```js
chrome.action.onClicked.addListener(async (tab) => {
  // store opener tab id so popup knows where to inject later
  chrome.storage.local.set({ openerTabId: tab.id });
  chrome.action.openPopup(); // optional; popup configured in manifest
});

chrome.runtime.onMessage.addListener(async (msg, sender, sendResponse) => {
  if (msg.type === 'extract-passport') {
    const { base64Image, tabId } = msg;
    // 1) call backend extract
    const extractResp = await fetch('http://localhost:3000/extract-passport', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ base64Image })
    }).then(r=>r.json());
    // 2) inject content script to scrape form fields
    const scrRes = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const inputs = [...document.querySelectorAll('input,select,textarea')].map(el=>({
          id: el.id || null, name: el.name || null, label: (function(){
            const lab = document.querySelector(`label[for="${el.id}"]`);
            return lab ? lab.innerText : null;
          })(), type: el.type || el.tagName.toLowerCase()
        }));
        return inputs;
      }
    });
    const formFields = scrRes[0].result;
    // 3) call backend map-fields
    const mapResp = await fetch('http://localhost:3000/map-fields', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ formFields, passportData: extractResp })
    }).then(r=>r.json());
    // 4) inject values into page
    await chrome.scripting.executeScript({
      target:{tabId},
      func: (mapping) => {
        for (const [fieldId, val] of Object.entries(mapping)) {
          const el = document.getElementById(fieldId) || document.querySelector(`[name="${fieldId}"]`);
          if (!el) continue;
          if (el.tagName === 'SELECT') {
            // try select by value/text
            for (const opt of el.options) {
              if (opt.value === val || opt.text === val) { el.value = opt.value; break; }
            }
          } else if (el.type === 'checkbox' || el.type === 'radio') {
            el.checked = !!val;
          } else {
            el.value = val;
          }
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      },
      args: [mapResp]
    });
    sendResponse({ success: true });
  }
  return true; // keep sendResponse alive
});
```

### `extension/upload.html` + `upload.js`
- Simple popup UI to pick image, convert to base64, read `openerTabId` from `chrome.storage.local`, and `chrome.runtime.sendMessage({ type:'extract-passport', base64Image, tabId })`.

---

## ⚠️ Security & Limitations
- Local backend assumed at `http://localhost:3000` — **not** production secure.  
- OpenAI API key must be kept secret (use env vars).  
- GPT accuracy depends on image quality; not guaranteed.  
- Mapping may fail on non-standard labels.  
- Hardcoded defaults (phone/email) used where data cannot be extracted.

---

## ♻️ Potential improvements
- Add manual mapping override in popup.  
- Retry & confidence thresholds for AI calls.  
- Cache extractions to speed repeated fills.  
- Deploy backend with secure auth & HTTPS.  
- Support CNIC / driver license templates.

---

## ✅ Notes for repo
- Place `passport_autofill_flow.png` in repository root to render in README.  
- Add `.gitignore` to exclude `node_modules`, local `.env`, and build artifacts.

---

## License
MIT — adapt as needed.

