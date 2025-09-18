function startDetection() {
  if (typeof cv === 'undefined' || !video) {
    console.error("OpenCV o video no inicializado");
    return;
  }

  const cap = new cv.VideoCapture(video);
  const width = video.videoWidth || video.width || 640;
  const height = video.videoHeight || video.height || 480;
  canvas.width = width; canvas.height = height;

  // Mats reutilizables
  let frame = new cv.Mat(height, width, cv.CV_8UC4);
  let gray = new cv.Mat();
  let prevGray = new cv.Mat();
  let diff = new cv.Mat();

  // Parámetros ajustables (puedes cambiarlos)
  const params = {
    frameSkip: 2,            // procesa 1 de cada N frames (reduce ruido)
    intensityThresh: 25,     // umbral de diferencia de intensidad (0-255)
    minActiveFrames: 3,      // cuántos frames consecutivos para considerar "activo"
    cooldownMs: 700,         // tiempo mínimo entre conteos en ms
    // porcentajes (como fracción del área del ROI)
    highPct: { eyes: 0.02, brows: 0.015, mouth: 0.03 },
    lowPct:  { eyes: 0.006, brows: 0.004,  mouth: 0.008 }
  };

  // Conteos y estados por ROI
  const counts = { eyes: 0, brows: 0, mouth: 0 };
  const states = {
    eyes:  { state: 'idle', consecutiveActive: 0, consecutiveInactive: 0, lastToggle: 0 },
    brows: { state: 'idle', consecutiveActive: 0, consecutiveInactive: 0, lastToggle: 0 },
    mouth: { state: 'idle', consecutiveActive: 0, consecutiveInactive: 0, lastToggle: 0 }
  };

  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);
  let frameCounter = 0;

  function clampRect(r) {
    r.x = Math.max(0, Math.min(r.x, width - 1));
    r.y = Math.max(0, Math.min(r.y, height - 1));
    r.width = Math.max(1, Math.min(r.width, width - r.x));
    r.height = Math.max(1, Math.min(r.height, height - r.y));
    return r;
  }

  function processVideo() {
    try {
      cap.read(frame);
      // convertir a gris y suavizar
      cv.cvtColor(frame, gray, cv.COLOR_RGBA2GRAY);
      cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);

      frameCounter++;
      if (frameCounter % params.frameSkip === 0) {
        if (!prevGray.empty()) {
          // diferencia absoluta y binarizar
          cv.absdiff(gray, prevGray, diff);
          cv.threshold(diff, diff, params.intensityThresh, 255, cv.THRESH_BINARY);
          // limpiar ruido
          cv.morphologyEx(diff, diff, cv.MORPH_OPEN, kernel);
          cv.morphologyEx(diff, diff, cv.MORPH_CLOSE, kernel);

          // ROIs aproximadas (basadas en proporciones del frame)
          const fx = Math.floor(width * 0.2), fy = Math.floor(height * 0.12);
          const fw = Math.floor(width * 0.6), fh = Math.floor(height * 0.6);

          const eyesRect  = clampRect(new cv.Rect(fx + Math.floor(fw * 0.15), fy + Math.floor(fh * 0.18), Math.floor(fw * 0.7), Math.floor(fh * 0.18)));
          const browsRect = clampRect(new cv.Rect(fx + Math.floor(fw * 0.15), fy + Math.floor(fh * 0.08), Math.floor(fw * 0.7), Math.floor(fh * 0.1)));
          const mouthRect = clampRect(new cv.Rect(fx + Math.floor(fw * 0.2), fy + Math.floor(fh * 0.55), Math.floor(fw * 0.6), Math.floor(fh * 0.18)));

          function evalROI(rect, name) {
            const roi = diff.roi(rect);
            const nonZero = cv.countNonZero(roi);
            const area = rect.width * rect.height;
            const perc = nonZero / area;
            roi.delete();

            const s = states[name];
            // Estado idle -> buscar transición a active
            if (s.state === 'idle') {
              if (perc >= params.highPct[name]) s.consecutiveActive++;
              else s.consecutiveActive = 0;

              if (s.consecutiveActive >= params.minActiveFrames) {
                const now = Date.now();
                if (now - s.lastToggle > params.cooldownMs) {
                  counts[name]++;           // contar solo en la transición
                  s.lastToggle = now;
                }
                s.state = 'active';
                s.consecutiveActive = 0;
              }
            } else { // state active -> esperar que baje para volver a idle
              if (perc <= params.lowPct[name]) s.consecutiveInactive++;
              else s.consecutiveInactive = 0;

              if (s.consecutiveInactive >= params.minActiveFrames) {
                s.state = 'idle';
                s.consecutiveInactive = 0;
              }
            }

            return { nonZero, area, perc };
          }

          const eyeStats = evalROI(eyesRect, 'eyes');
          const browStats = evalROI(browsRect, 'brows');
          const mouthStats = evalROI(mouthRect, 'mouth');

          // Dibujar rectángulos guía y valores de depuración
          cv.rectangle(frame, new cv.Point(eyesRect.x, eyesRect.y), new cv.Point(eyesRect.x + eyesRect.width, eyesRect.y + eyesRect.height), [255, 0, 0, 255], 2);
          cv.rectangle(frame, new cv.Point(browsRect.x, browsRect.y), new cv.Point(browsRect.x + browsRect.width, browsRect.y + browsRect.height), [0, 255, 0, 255], 2);
          cv.rectangle(frame, new cv.Point(mouthRect.x, mouthRect.y), new cv.Point(mouthRect.x + mouthRect.width, mouthRect.y + mouthRect.height), [0, 0, 255, 255], 2);

          function putText(text, x, y) {
            cv.putText(frame, text, new cv.Point(x, y), cv.FONT_HERSHEY_SIMPLEX, 0.45, [255, 255, 255, 255], 1);
          }
          putText(`eyes:${(eyeStats.perc*100).toFixed(2)}%`, eyesRect.x, eyesRect.y - 6);
          putText(`brows:${(browStats.perc*100).toFixed(2)}%`, browsRect.x, browsRect.y - 6);
          putText(`mouth:${(mouthStats.perc*100).toFixed(2)}%`, mouthRect.x, mouthRect.y + mouthRect.height + 16);
        }

        // actualizar prevGray
        gray.copyTo(prevGray);

        // actualizar UI
        document.getElementById("countEyes").textContent = counts.eyes;
        document.getElementById("countBrows").textContent = counts.brows;
        document.getElementById("countMouth").textContent = counts.mouth;
      }

      // mostrar frame
      cv.imshow(canvas, frame);

      requestAnimationFrame(processVideo);
    } catch (err) {
      console.error("Error en processVideo:", err);
    }
  }

  requestAnimationFrame(processVideo);
}

