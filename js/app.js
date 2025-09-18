// app.js
const video = document.getElementById("videoInput");
const canvas = document.getElementById("canvasOutput");

// pedir cámara
navigator.mediaDevices.getUserMedia({ video: true, audio: false })
  .then(stream => {
    video.srcObject = stream;
    video.play();

    // Esperar a que el video esté listo para obtener dimensiones
    video.addEventListener('loadedmetadata', () => {
      canvas.width = video.videoWidth || video.width;
      canvas.height = video.videoHeight || video.height;
    });

    // Iniciar detección cuando el video esté reproduciéndose y OpenCV esté listo
    video.addEventListener('playing', () => {
      // Si cv no está cargado, hacer polling hasta que lo esté
      if (typeof cv === 'undefined' || !cv.Mat) {
        console.log("Esperando a que OpenCV.js se inicialice...");
        const cvWait = setInterval(() => {
          if (window.cv && window.cv.Mat) {
            clearInterval(cvWait);
            startDetection(); // función definida en detector.js
          }
        }, 100);
      } else {
        startDetection();
      }
    });
  })
  .catch(err => {
    console.error("Error al acceder a la cámara: ", err);
  });
