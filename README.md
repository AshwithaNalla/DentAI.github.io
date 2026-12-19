# DentAI

[Open the browser app](https://ashwithanalla.github.io/DentAI.github.io/) · [Download the Python edition](https://github.com/AshwithaNalla/DentAI.github.io/releases/tag/v0.1.0)

Choose **Try synthetic X-rays** to run the model without entering patient information. Use a recent browser with WebAssembly, IndexedDB and JavaScript enabled. Initial analysis downloads the model and runtime.

The browser app stores records in IndexedDB on the same device and browser profile. It does not sync data, authenticate users, encrypt the database, or upload X-rays to an analysis server. Use de-identified research examples only. Clear records before sharing the browser. Clearing site data removes the records.

Each case supports two sets of five visits. Supply one image per visit, or a ZIP of named images. For PDF input, use a single radiograph on a single page. Verify the tooth number, calibration, visit label, platform, and contact points. The experimental synthetic-trained detector has no clinical validation. The stability score measures the consistency of estimated readings across image variations and cannot establish accuracy. The web implementation differs from the desktop algorithms.

Use **Print / PDF** for the current comparison. Use **Patients** to export confirmed readings to CSV. The desktop edition also includes a separate PDF study and thesis reporting workspace.

## Runtime

The site serves static files from the repository root. It bundles the synthetic YOLOv8n model converted to ONNX, ONNX Runtime Web, PDF.js and fflate. See the accompanying license files.
