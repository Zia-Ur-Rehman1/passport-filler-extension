console.log("🚀 Background Server started");

// Listen for when the extension icon is clicked
chrome.action.onClicked.addListener((tab) => {
  // 'tab' here is the tab object where the action (clicking the icon) occurred.
  const openerTabId = tab.id;

  // Store the openerTabId using chrome.storage.local so the upload.html script can access it.
  // We use the tab ID itself as part of the storage key to handle multiple windows/tabs.
  const storageKey = `openerTabId_${openerTabId}`;
  chrome.storage.local.set({ openerTabId: tab.id }, () => {
    if (chrome.runtime.lastError) {
      console.error("Error saving opener tab ID:", chrome.runtime.lastError);
    } else {
      console.log(`Opener tab ID ${openerTabId} saved for key ${storageKey}`);

      // Now, create the upload popup window.
      chrome.windows.create({
        url: chrome.runtime.getURL("upload.html"),
        type: "popup",
        width: 620,
        height: 700
        // We don't pass the tab ID directly here, the upload.html script will fetch it from storage.
      });
    }
  });
});

// Listen for message from upload.js
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type !== 'extract-passport') return;

  // The tabId in the message from upload.js should now be the opener tab ID
  // fetched from storage in upload.js. We'll use this tabId to target the scripting calls.
  const targetTabId = message.tabId;

  if (!targetTabId) {
    console.error("❌ Message received without targetTabId");
    sendResponse({ success: false, error: "Missing targetTabId in message." });
    return true; // Needed for async sendResponse
  }

  (async () => {
    console.log(`📨 Message received from upload UI for tab ${targetTabId}:`, message);

    try {
      // Step 1: Extract passport data
      console.log("⏳ Calling backend to extract passport data...");
      const extractRes = await fetch('http://localhost:3000/extract-passport', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: message.base64Image })
      });

      if (!extractRes.ok) {
          const errorText = await extractRes.text();
          throw new Error(`Backend extraction failed: ${extractRes.status} - ${errorText}`);
      }

      const passportData = await extractRes.json();
      console.log("✅ Passport data extracted:", passportData);

      // Step 2: Ensure content script is injected (required for file://)
      console.log(`⏳ Injecting content.js into tab ${targetTabId}...`);
      await chrome.scripting.executeScript({
        target: { tabId: targetTabId },
        files: ['content.js']
      });
      console.log(`✅ content.js injected into tab ${targetTabId}.`);

      // Step 3: Collect form fields from the target tab
      console.log(`⏳ Collecting form fields from tab ${targetTabId}...`);
      const formFieldsResults = await chrome.scripting.executeScript({
        target: { tabId: targetTabId },
        func: () => {
          const fields = [];
          document.querySelectorAll('input, select, textarea').forEach(el => {
             // Add more attributes if needed for better mapping
            fields.push({
              id: el.id || "",
              label: el.labels?.[0]?.innerText.trim() || "", // Trim label whitespace
              name: el.name || "",
              placeholder: el.placeholder || "",
              type: el.type || el.tagName,
              value: el.value || "" // Include current value might be helpful
            });
          });
          return fields;
        }
      });

      // Check if execution was successful and has results
      if (!formFieldsResults || !formFieldsResults[0] || typeof formFieldsResults[0].result === 'undefined') {
           throw new Error("Failed to collect form fields from the target tab.");
      }
      const formFields = formFieldsResults[0].result;

      console.log("🧾 Collected form fields:", formFields);

      // Step 4: Call backend to map fields
      console.log("⏳ Calling backend to map fields...");
      const mapRes = await fetch('http://localhost:3000/map-fields', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formFields, passportData })
      });

      if (!mapRes.ok) {
           const errorText = await mapRes.text();
           throw new Error(`Backend mapping failed: ${mapRes.status} - ${errorText}`);
       }

      const fieldMapping = await mapRes.json();
      console.log("🔗 Field mapping received:", fieldMapping);

      // Step 5: Inject values into the form
      console.log(`⏳ Injecting values into form in tab ${targetTabId}...`);
      await chrome.scripting.executeScript({
        target: { tabId: targetTabId },
        func: (mapping) => {
          console.log("📌 Injecting mapping into form:", mapping);
          let injectedCount = 0;
          for (const [id, value] of Object.entries(mapping)) {
            const el = document.getElementById(id);
            if (!el) {
              console.warn(`Element with ID "${id}" not found.`);
              continue; // Skip if element not found
            }

            // Convert value to appropriate type if necessary before injection
            const valToInject = (el.type === 'number' || el.tagName === 'SELECT') ? String(value) : value;


            if (el.tagName === "SELECT") {
              let optionFound = false;
              // Try matching by value first
              for (let i = 0; i < el.options.length; i++) {
                if (el.options[i].value === valToInject) {
                  el.selectedIndex = i;
                  optionFound = true;
                  injectedCount++;
                  break;
                }
              }
              // If not found by value, try matching by trimmed lowercase text
              if (!optionFound) {
                 const trimmedValue = String(value).trim().toLowerCase();
                 for (let i = 0; i < el.options.length; i++) {
                   if (el.options[i].text.trim().toLowerCase() === trimmedValue) {
                     el.selectedIndex = i;
                     optionFound = true;
                     injectedCount++;
                     break;
                   }
                 }
              }
              // Optional: Handle case where value is an index (less robust but sometimes used)
              if (!optionFound && typeof value === "number" && value >= 0 && value < el.options.length) {
                el.selectedIndex = value;
                 injectedCount++;
              }
               if(!optionFound) {
                   console.warn(`No matching option found for select element ID "${id}" with value "${value}".`);
               }

            } else if (el.type === "checkbox" || el.type === "radio") {
               // Assume backend sends boolean or truthy/falsy value for checked state
              el.checked = !!value;
               injectedCount++;
            } else {
               // For text inputs, textareas, number inputs etc.
              el.value = valToInject;
              injectedCount++;
            }
             // Trigger change/input events if needed by the target page's scripts
             el.dispatchEvent(new Event('input', { bubbles: true }));
             el.dispatchEvent(new Event('change', { bubbles: true }));
          }
          console.log(`📌 Injected ${injectedCount} fields.`);
        },
        args: [fieldMapping] // Pass the mapping data as arguments
      });

      console.log("✅ Form filling complete.");
      sendResponse({ success: true });

    } catch (error) {
      console.error("❌ Background processing error:", error);
      sendResponse({ success: false, error: error.message });
    }
  })();

  return true; // Needed for async sendResponse
});
