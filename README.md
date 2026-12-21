# DentAI

[Open the browser app](https://ashwithanalla.github.io/DentAI.github.io/) · [Download the Python edition](https://github.com/AshwithaNalla/DentAI.github.io/releases/tag/v0.1.0)

Choose **Try synthetic X-rays** to run the model without entering patient information. Use a recent browser with WebAssembly, IndexedDB and JavaScript enabled. Initial analysis downloads the model and runtime.

The browser app stores records in IndexedDB on the same device and browser profile. It does not sync data, authenticate users, encrypt the database, or upload X-rays to an analysis server. Use de-identified research examples only. Clear records before sharing the browser. Clearing site data removes the records.

Sets start at immediate post-op, followed by one week, one month and three months. Six months is optional. Previously saved preoperative images are available under Archive in the comparison selectors and do not use a postoperative slot. Supply one image per visit, or a ZIP of named images. For PDF input, use a single radiograph on a single page. Verify the tooth number, calibration, visit label, platform, and contact points. The experimental synthetic-trained detector has no clinical validation. The stability score measures the consistency of estimated readings across image variations and cannot establish accuracy. The web implementation differs from the desktop algorithms.

Use **Print / PDF** for the current comparison. Use **Patients** to export confirmed readings to CSV. The desktop edition also includes a separate PDF study and thesis reporting workspace.

## Runtime

The site serves static files from the repository root. It bundles the synthetic YOLOv8n model converted to ONNX, ONNX Runtime Web, PDF.js and fflate. See the accompanying license files.

## Research measurement workflow

The bundled ONNX detector is the existing experimental YOLOv8n trained on synthetic
images. No real-image retraining or independent clinical validation has been performed.
Its confidence is a model score, not a calibrated probability or measurement accuracy.
The default is 0.95. Set the import confidence between 0.10 and 0.99; automatic
landmarks require both the chosen threshold and 0.95. Predictions from 0.10 upward
are retained after non-maximum suppression for review and threshold comparisons.
Candidates below the chosen threshold remain in the score list for manual review. Orange boxes meet the chosen threshold but require manual review; green boxes meet the automatic acceptance threshold.
If inference fails or no implant qualifies, radiographs remain available for manual
placement. The anatomical suggestions are experimental image-processing estimates
within a detected implant box, not a trained anatomical keypoint model.

Set 1 shows the radiograph and full reading details for each visit, including model provenance, candidate scores, original AI and current measurements, calibration, verified baseline change, examiner and correction notes. Selecting a card opens a larger view with the same details; use Review measurements to edit the selected radiograph. Missing visits remain in their chronological slots. Select or drag the two platform endpoints, apex, and first mesial/distal bone contacts.
Calibrate by known implant length, known diameter (platform endpoint separation), or
two marked radiographic grid points separated by the entered spacing. Distances
are signed projections along the platform-midpoint-to-apex axis, relative to the
corresponding platform edge. Positive values point apically. Display precision is
0.01 mm and does not establish physical accuracy. The immediate postoperative
verified reading for the same tooth and set supplies the baseline. Verify each
reading with examiner code before using its results; opening and correcting a
confirmed reading requires reconfirmation. Save to retain an examiner and verification
history alongside the original model landmarks and scores. Previously confirmed
legacy readings retain the original calculation until they are reopened for review.

ImageJ/ImageTool comparison, optional stability analysis, and validation and reliability statistics are accessed on demand. Open Optional research checks on a radiograph, or Optional research tools from Patients. Stability is calculated only when requested on import (the synthetic demonstration also exercises it).

In the patient register, export full research CSV or Excel, or the confirmed-only
CSV. Download a verified annotated PNG from the review panel, and use Print / PDF for
side-by-side reports. Reference check records independent ImageJ or ImageTool
measurements by examiner and session. Record a distinct session for repeat
measurements and annotate reference implant presence and independent box corners.
The validation dialog compares threshold-based image-level presence classification
and single-reference-box detection at IoU ≥ 0.50, and reports paired MAE, RMSE, absolute-agreement ICC(A,1) and Bland–Altman bias and
95% limits of agreement. Comparisons use the first recorded reference per image;
observer comparisons use first/second sessions or the first session per examiner.
A missing denominator or insufficient data reports N/A. These descriptive statistics
treat images as observations; repeated observations within one patient require
patient-level statistical analysis for inference.

## Training and independent validation

Use real de-identified IOPA radiographs, record the patient's dataset assignment,
and record independently assessed implant presence. Positive training images require
manual implant bounding-box corners (select reference box upper left and lower right)
and verified landmarks; negative radiographs need an independent absent assessment.
The dataset ZIP includes original PNGs, YOLO normalized box labels, landmark JSON
annotations, patient-level manifest and data.yaml. All visits for a patient receive
the same split. An identical image hash across splits blocks export. Use one unique
patient code per individual before assigning training, validation or testing.
Review the exported manifest for duplicate patients, near-duplicate images, study
group balance and annotation quality before training. Keep the test split held out.

Extract the ZIP into its own directory and use the Ultralytics YOLOv8 environment
with the generated data.yaml (adjust its path to the extracted directory if needed).
A detector training command is, for example,
`yolo detect train model=yolov8n.pt data=/absolute/path/to/data.yaml imgsz=640`.
Evaluate the resulting checkpoint using the held-out test split independently.
Before replacing the bundled model, confirm the ONNX input/output schema,
preprocessing, export settings and postprocessing; retraining and model integration
require actual annotated data and evaluation. Record checkpoint, data manifest,
training and validation results before changing the displayed model status.


## Use a separately trained detector

Open **AI model** in the header. Select a locally obtained ONNX detector and enter
its source publication/repository, training provenance, input size, class count,
and implant class indices. The software checks input compatibility with a local
inference probe and requires a raw YOLO detection output shaped
`[1, 4 + class count, number of predictions]` (without embedded NMS).
The model is stored separately from patient records in browser-local IndexedDB.
Imported scans retain the model name, source, declared training status and SHA-256
of the supplied weights. User-entered training provenance must be independently
verified against the source; loading a model alone does not establish measurement
or detection reliability.

A published IOPA implant-identification dataset and hosted model are available at
https://universe.roboflow.com/lamiaa/implant-recognition (three implant brands;
see the associated study https://doi.org/10.1038/s41598-025-15383-0).
The PRAD segmentation project includes implant and bone labels in clinical
periapical radiographs, but releases the dataset through an application process:
https://github.com/nkicsl/PRAD. Neither source provided a confirmed downloadable
compatible ONNX checkpoint at the time of this update. The local model loader
requires a separately obtained compatible checkpoint; a hosted inference service
would have different data-handling requirements.
