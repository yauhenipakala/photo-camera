/*global
  window
*/
import { applyPixelFilter, canvasFilterSupported, cssFilter } from './filters.js';

(function (_w, _d) {
  'use strict';

  var width = 1280,
    height = 720,
    video = _d.querySelector('#video'),
    viewfinder = _d.querySelector('.viewfinder'),
    capture = _d.querySelector('#capture'),
    canvas = _d.querySelector('#canvas'),
    sources = _d.querySelector('#sources'),
    filters = _d.querySelector('#filters'),
    mirroring = _d.querySelector('#mirroring'),
    error = _d.querySelector('#error'),
    photo = _d.querySelector('#photo'),
    download = _d.querySelector('#download'),
    isMirroringEnabled = false,
    _stream = null,
    videoStyleTransform = 'scaleX(-1)';

  // function

  function currentFilter() {
    return filters.querySelector('input:checked').value;
  }

  function log(message) {
    var line = _d.createElement('div');
    line.textContent = 'Error: ' + message;
    error.appendChild(line);
  }

  function createOption(value, text) {
    var e = _d.createElement('option');
    e.value = value;
    e.text = text;
    return e;
  }

  function clearPhoto() {
    var context = canvas.getContext('2d');
    context.fillStyle = '#AAA';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  // photo px per CSS px of the preview (the video is shown with object-fit: contain)
  function previewScale(photoWidth, photoHeight) {
    var shown = Math.min(video.clientWidth / photoWidth, video.clientHeight / photoHeight);
    return shown > 0 ? 1 / shown : 1;
  }

  function takePicture() {

    var context = canvas.getContext('2d'),
      filter = currentFilter(),
      // capture at the real stream size, so portrait cameras aren't stretched
      photoWidth = video.videoWidth || width,
      photoHeight = video.videoHeight || height,
      scale;

    if (photoWidth && photoHeight) {
      scale = previewScale(photoWidth, photoHeight);
      canvas.width = photoWidth;
      canvas.height = photoHeight;

      if (!isMirroringEnabled) {
        context.translate(canvas.width, 0);
        context.scale(-1, 1);
      }

      // https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/filter
      if (canvasFilterSupported) {
        context.filter = cssFilter(filter, scale);
      }

      context.drawImage(video, 0, 0, photoWidth, photoHeight);

      if (!canvasFilterSupported) {
        applyPixelFilter(context, filter, scale);
      }

      photo.classList.add('has-photo');
      download.disabled = false;
    } else {
      clearPhoto();
    }
  }

  function applyMirroring() {
    if (isMirroringEnabled) {
      video.style.transform = 'none';
    } else {
      video.style.transform = videoStyleTransform;
    }
  }

  function playStream(stream) {
    _stream = stream;
    applyMirroring();

    video.srcObject = stream;
    video.onloadedmetadata = function () {
      video.play();
    };
  }

  function stopStream() {
    if (_stream !== null) {
      _stream.getTracks().forEach(function (track) {
        track.stop();
      });
      _stream = null;
    }
  }

  function stopPlay() {
    stopStream();
    // disable video
    video.pause();
    video.src = '';
  }

  function handleError(error) {
    _w.console.error(error);
    log(error.message || error);
  }

  function handlePermissionError(err) {
    _w.console.error(err);
    var message;
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      message = 'Camera access was denied. Please allow camera access in your browser settings and reload the page.';
    } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      message = 'No camera was found on this device.';
    } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      message = 'Camera is already in use by another application.';
    } else if (err.name === 'OverconstrainedError') {
      message = 'No camera satisfies the requested constraints.';
    } else if (err.name === 'SecurityError') {
      message = 'Camera access is blocked by a security policy. Make sure the page is served over HTTPS or localhost.';
    } else {
      message = err.message || 'An unknown error occurred while accessing the camera.';
    }
    log(message);
  }

  function requestPermission() {
    if (_w.isSecureContext === false) {
      log('Camera access requires a secure connection. Please open this page over HTTPS or from localhost.');
      return;
    }

    if (!_w.navigator.mediaDevices || !_w.navigator.mediaDevices.getUserMedia) {
      log('Camera API is not supported in this browser. Try upgrading to a recent version of Safari, Chrome, or Firefox.');
      return;
    }

    _w.navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      .then(function (tempStream) {
        // Permission granted — stop the temporary stream and enumerate real devices
        tempStream.getTracks().forEach(function (track) { track.stop(); });
        start();
      })
      .catch(handlePermissionError);
  }

  function initGetUserMedia(deviceId) {
    if (!deviceId) {
      log('Selected device not loaded [DeviceId="' + deviceId + '"]');
      stopPlay();
      return;
    }

    if (!_w.navigator.mediaDevices || !_w.navigator.mediaDevices.getUserMedia) {

      log('getUserMedia() not supported');
    } else {

      var constraints = {
        video: {
          width: width,
          height: height,
          // exact, otherwise browsers (mobile especially) may keep the default camera
          deviceId: { exact: deviceId }
        },
        audio: false
      };

      // phones can't open a second camera while the current one is still running
      stopStream();

      // https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
      _w.navigator.mediaDevices.getUserMedia(constraints)
        .catch(function (err) {
          if (err.name !== 'OverconstrainedError') {
            throw err;
          }
          // the exact device can't be opened, fall back to treating it as a preference
          constraints.video.deviceId = deviceId;
          return _w.navigator.mediaDevices.getUserMedia(constraints);
        })
        .then(playStream)
        .catch(handleError);
    }
  }

  function gotDevices(deviceInfos) {
    var addedDeviceIds = [].map.call(sources.querySelectorAll('option[value]'), x => x.value);

    deviceInfos.forEach(function (deviceInfo) {
      if (deviceInfo.kind === 'videoinput') {
        var optionTitle = deviceInfo.label || 'camera ' + (sources.length + 1);
        if (addedDeviceIds.indexOf(deviceInfo.deviceId) === -1) {
          sources.appendChild(createOption(deviceInfo.deviceId, optionTitle));
        }
      }
    });

    // Safari keeps the disabled placeholder selected, so pick the first camera explicitly
    if (!sources.value) {
      var firstCamera = sources.querySelector('option:not([disabled])');
      if (firstCamera) {
        sources.value = firstCamera.value;
      }
    }
  }

  function start() {
    // https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices
    if (!_w.navigator.mediaDevices || !_w.navigator.mediaDevices.enumerateDevices) {

      log('enumerateDevices() not supported.');
    } else {

      _w.navigator.mediaDevices.enumerateDevices()
        .then(gotDevices)
        .then(function () {
          initGetUserMedia(sources.value);
        })
        .catch(handleError);
    }
  }

  function getFullscreenElement() {
    return _d.fullscreenElement ||
      _d.webkitFullscreenElement ||
      _d.mozFullScreenElement ||
      _d.msFullscreenElement ||
      null;
  }

  function exitFullScreen() {
    var exit = _d.exitFullscreen ||
      _d.webkitExitFullscreen ||
      _d.mozCancelFullScreen ||
      _d.msExitFullscreen;

    if (exit) {
      var result = exit.call(_d);
      if (result && typeof result.catch === 'function') {
        result.catch(function (err) {
          console.log(err);
          log('Error attempting to exit fullscreen mode: ' + err.message + ' ' + err.name);
        });
      }
    }
  }

  function toggleFullScreen() {
    // Fullscreen the viewfinder container instead of <video> so mirroring
    // (CSS transform) and filters stay applied in fullscreen on all browsers.
    if (getFullscreenElement()) {
      exitFullScreen();
      return;
    }

    if (viewfinder.classList.contains('is-fullscreen')) {
      viewfinder.classList.remove('is-fullscreen');
      return;
    }

    var request = viewfinder.requestFullscreen ||
      viewfinder.webkitRequestFullscreen ||
      viewfinder.mozRequestFullScreen ||
      viewfinder.msRequestFullscreen;

    if (!request) {
      // Fallback for mobile browsers (e.g. iOS Safari) where element fullscreen is unsupported.
      viewfinder.classList.add('is-fullscreen');
      return;
    }

    try {
      var result = request.call(viewfinder);
      if (result && typeof result.catch === 'function') {
        result.catch(function () {
          viewfinder.classList.add('is-fullscreen');
        });
      }
    } catch (err) {
      viewfinder.classList.add('is-fullscreen');
    }
  }

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function downloadPhoto() {
    var now = new Date(),
      fileName = 'photo-' + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
        '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + '.png';

    canvas.toBlob(function (blob) {
      var url = _w.URL.createObjectURL(blob),
        link = _d.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      _w.setTimeout(function () {
        _w.URL.revokeObjectURL(url);
      }, 0);
    }, 'image/png');
  }

  // main
  requestPermission();

  // events

  capture.addEventListener('click', function (e) {
    _w.setTimeout(takePicture, 0);
    e.preventDefault();
  }, false);

  sources.addEventListener('change', function (e) {
    initGetUserMedia(e.target.value);
    e.preventDefault();
  }, false);

  filters.addEventListener('change', function (e) {
    video.style.filter = cssFilter(e.target.value);
    e.preventDefault();
  }, false);

  download.addEventListener('click', function (e) {
    downloadPhoto();
    e.preventDefault();
  }, false);

  mirroring.addEventListener('change', function (e) {
    isMirroringEnabled = e.target.checked;
    applyMirroring();
  });

  viewfinder.addEventListener('dblclick', function () {
    toggleFullScreen();
  }, false);

  _d.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && viewfinder.classList.contains('is-fullscreen')) {
      viewfinder.classList.remove('is-fullscreen');
      return;
    }

    if (e.key === 'Enter') {
      var tag = e.target && e.target.tagName;
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'A') {
        return;
      }
      toggleFullScreen();
    }
  }, false);

}(window, window.document));
