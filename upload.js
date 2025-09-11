document.addEventListener('DOMContentLoaded', () => {
    const dropArea = document.getElementById('dropArea');
  const imageInput = document.getElementById('imageUpload');
  const preview = document.getElementById('preview');
  const extractBtn = document.getElementById('extractBtn');
  const closeBtn = document.getElementById('closeBtn');
  let files = [];
// Drag & drop logic
  dropArea.addEventListener('click', () => imageInput.click());
  dropArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropArea.classList.add('dragover');
  });
  dropArea.addEventListener('dragleave', () => {
    dropArea.classList.remove('dragover');
  });
  dropArea.addEventListener('drop', (e) => {
    e.preventDefault();
    dropArea.classList.remove('dragover');
    handleFiles(e.dataTransfer.files);
  });
  imageInput.addEventListener('change', (e) => {
    handleFiles(e.target.files);
  });

  // Function to handle selected files (your existing code)
  function handleFiles(selectedFiles) {
    files = Array.from(selectedFiles).filter(file => file.type.startsWith('image/'));
    preview.innerHTML = files.map(file => `<div>${file.name}</div>`).join('');
    console.log("Files selected:", files);
    dropArea.classList.toggle('has-files', files.length > 0);
    extractBtn.disabled = files.length === 0;
  }

  extractBtn.addEventListener('click', () => {
    if (!files.length) {
      alert("Please add at least one image.");
      return;
    }

    const reader = new FileReader();

    reader.onloadend = () => {
  const base64Image = reader.result.split(',')[1];

  chrome.storage.local.get('openerTabId', (data) => {
    const openerTabId = data.openerTabId;
    if (!openerTabId) {
      alert("❌ Could not determine the original tab.");
      return;
    }

    chrome.runtime.sendMessage(
      {
        type: 'extract-passport',
        base64Image,
        tabId: openerTabId
      },
      (response) => {
        if (chrome.runtime.lastError) {
          alert("❌ Runtime Error: " + chrome.runtime.lastError.message);
          return;
        }
        if (!response) {
          alert("❌ No response from background.");
          return;
        }
        if (response.success) {
          alert("✅ Form filled successfully!");
          window.close();
        } else {
          alert("❌ Error: " + response.error);
        }
      }
    );
  });
};

    reader.readAsDataURL(files[0]);
    extractBtn.disabled = true;
  });

  closeBtn.addEventListener('click', () => {
    window.close();
  });
});
