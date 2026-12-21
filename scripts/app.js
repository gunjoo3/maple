const audio = document.querySelector("audio");
const cover = document.querySelector(".song-info img");
const backdropImg = document.getElementById("ambient-backdrop-img");
const library = document.querySelector(".library");

const libraryLink = document.getElementById("library-link");
let librarySongs = Array.from(document.querySelectorAll(".library-song"));
let playStatus = false;
let currentPlayingId = null;

// 앨범 아트 슬라이드 타이머 핸들러
let slideTimeout1 = null;
let slideTimeout2 = null;

// 로컬 스토리지 키
const STORAGE_KEY = "maple_last_song_id";
const SHUFFLE_STORAGE_KEY = "maple_shuffle_state";

// IndexedDB 설정
const DB_NAME = "MapleAudioCacheDB";
const DB_VERSION = 1;
const STORE_NAME = "audioStore";
let currentBlobUrl = null;

// ===================================================
// 사파리 & 삼성 인터넷 핀치 줌 차단
// ===================================================
document.addEventListener(
  "touchmove",
  (event) => {
    if (event.touches && event.touches.length > 1) {
      event.preventDefault();
    }
  },
  { passive: false }
);

["gesturestart", "gesturechange", "gestureend"].forEach((eventName) => {
  document.addEventListener(
    eventName,
    (event) => {
      event.preventDefault();
    },
    { passive: false }
  );
});

// 메인 화면 상시 노출 토스트 메시지 함수
let toastTimeout = null;
function showToast(msg) {
  const toastEl = document.getElementById("toast2") || document.getElementById("toast");
  if (!toastEl) return;

  toastEl.innerText = msg;
  toastEl.classList.add("reveal");

  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toastEl.classList.remove("reveal");
  }, 2200);
}
window.toast = showToast;
window.toast2 = showToast;

// 배경 은은한 백드롭 전환 (부드러운 크로스페이드)
function updateBackdrop(src) {
  if (!backdropImg) return;
  backdropImg.style.opacity = "0.2";
  setTimeout(() => {
    backdropImg.src = src;
    backdropImg.style.opacity = "0.6";
  }, 200);
}

// IndexedDB 연결
function getDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// IndexedDB에서 캐시된 음원 가져오기
async function getCachedAudio(id) {
  try {
    const db = await getDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result ? request.result.blob : null);
      request.onerror = () => resolve(null);
    });
  } catch (e) {
    return null;
  }
}

// 백그라운드에서 음원을 다운로드하여 IndexedDB에 저장
async function cacheAudio(id, url) {
  try {
    const response = await fetch(url);
    if (!response.ok) return;
    const blob = await response.blob();
    const db = await getDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.put({ id: id, blob: blob });
  } catch (e) {
    console.log("음원 로컬 캐싱 실패:", e);
  }
}

// 음원 소스 세팅 (잠금화면/백그라운드 전환 지연 최소화)
async function setAudioSource(song, autoPlay = false) {
  const previousBlobUrl = currentBlobUrl;
  const cachedBlob = await getCachedAudio(song.id);

  if (cachedBlob) {
    const nextBlobUrl = URL.createObjectURL(cachedBlob);
    currentBlobUrl = nextBlobUrl;
    audio.src = nextBlobUrl;
    audio.load();
    if (previousBlobUrl && previousBlobUrl !== nextBlobUrl) {
      setTimeout(() => URL.revokeObjectURL(previousBlobUrl), 1500);
    }
  } else {
    currentBlobUrl = null;
    audio.src = song.audio;
    audio.load();
    if (previousBlobUrl) {
      setTimeout(() => URL.revokeObjectURL(previousBlobUrl), 1500);
    }
    cacheAudio(song.id, song.audio);
  }

  if (autoPlay) {
    startPlayback(song);
  }
}

// 최초 1회 회전 애니메이션 종료 후 재실행 방지
if (cover) {
  cover.addEventListener(
    "animationend",
    () => {
      cover.classList.add("loaded");
    },
    { once: true }
  );
}

libraryLink.addEventListener("click", openLibrary);

function openLibrary() {
  if (library.classList.contains("library-opened")) {
    library.classList.remove("library-opened");
    libraryLink.classList.remove("library-opened-link");
  } else {
    library.classList.add("library-opened");
    libraryLink.classList.add("library-opened-link");
    const currentSelected = document.querySelector(".library-song.selected");
    if (currentSelected) {
      currentSelected.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
}

function syncSelectedSongUI(songId, shouldScroll = false) {
  currentPlayingId = Number(songId);
  librarySongs.forEach((songEl) => {
    const isMatch = Number(songEl.id) === currentPlayingId;
    songEl.classList.toggle("selected", isMatch);
    if (isMatch && shouldScroll) {
      songEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });
}

librarySongs.forEach((song) => {
  song.addEventListener("click", () => {
    syncSelectedSongUI(song.id, true);
    const selectedSong = songs.find((s) => Number(s.id) === Number(song.id));
    if (selectedSong) {
      removeFromShuffleQueue(selectedSong.id);
      playSong(selectedSong);
    }
  });
});

const name = document.querySelector(".song-info h2");
const artist = document.querySelector(".song-info h3");
const number = document.querySelector(".song-info h5");
const durationInput = document.querySelector(".player input");
const currentTime = document.querySelector(".player span");

// 제목 긴 경우에만 왕복 슬라이드 애니메이션 실행
let marqueeTimeout = null;

function updateTitleMarquee(isInitial = false) {
  if (!name || !name.parentElement) return;

  if (marqueeTimeout) {
    clearTimeout(marqueeTimeout);
    marqueeTimeout = null;
  }

  name.classList.remove("marquee");
  name.style.removeProperty("--marquee-dist");

  const containerWidth = name.parentElement.clientWidth;
  const textWidth = name.scrollWidth;
  const overflowDist = textWidth - containerWidth;

  if (overflowDist > 6) {
    name.style.setProperty("--marquee-dist", `${overflowDist + 16}px`);
    const delay = isInitial ? 1750 : 250;
    marqueeTimeout = setTimeout(() => {
      if (name.scrollWidth - name.parentElement.clientWidth > 6) {
        name.classList.add("marquee");
      }
    }, delay);
  }
}

// 상대 경로 이미지를 절대 경로로 변환
function getAbsoluteUrl(relativeUrl) {
  try {
    return new URL(encodeURI(relativeUrl), window.location.href).href;
  } catch (e) {
    return relativeUrl;
  }
}

// OS 잠금화면 / 상단바 미디어 세션 동기화
function updateMediaSession(song) {
  if ("mediaSession" in navigator && song) {
    const fullArtworkUrl = getAbsoluteUrl(song.cover);

    navigator.mediaSession.metadata = new MediaMetadata({
      title: song.name,
      artist: song.artist,
      album: "메이플스토리 BGM",
      artwork: [
        { src: fullArtworkUrl, sizes: "96x96", type: "image/png" },
        { src: fullArtworkUrl, sizes: "128x128", type: "image/png" },
        { src: fullArtworkUrl, sizes: "192x192", type: "image/png" },
        { src: fullArtworkUrl, sizes: "256x256", type: "image/png" },
        { src: fullArtworkUrl, sizes: "384x384", type: "image/png" },
        { src: fullArtworkUrl, sizes: "512x512", type: "image/png" },
      ],
    });

    navigator.mediaSession.setActionHandler("play", () => {
      if (!playStatus) playPause();
    });
    navigator.mediaSession.setActionHandler("pause", () => {
      if (playStatus) playPause();
    });
    navigator.mediaSession.setActionHandler("previoustrack", () => {
      skipSong("backward");
    });
    navigator.mediaSession.setActionHandler("nexttrack", () => {
      skipSong("forward");
    });
    navigator.mediaSession.setActionHandler("seekto", (details) => {
      if (details.seekTime !== undefined && !isNaN(details.seekTime)) {
        audio.currentTime = details.seekTime;
        updatePositionState();
      }
    });
  }
}

// OS 상태바 진행 시간 실시간 동기화
function updatePositionState() {
  if ("mediaSession" in navigator && "setPositionState" in navigator.mediaSession) {
    if (audio.duration && !isNaN(audio.duration) && isFinite(audio.duration)) {
      const safePosition = Math.min(Math.max(0, audio.currentTime), audio.duration);
      try {
        navigator.mediaSession.setPositionState({
          duration: audio.duration,
          playbackRate: audio.playbackRate || 1,
          position: safePosition,
        });
      } catch (e) {
        // 일부 브라우저 상태 전환 시 무시
      }
    }
  }
}

const playPauseIcon = document.getElementById("play-pause");

function startPlayback(song) {
  const currentSongData =
    song ||
    (typeof songs !== "undefined" &&
      songs.find((s) => Number(s.id) === Number(currentPlayingId || (songs[0] && songs[0].id)))) ||
    (typeof songs !== "undefined" && songs[0]);

  if (currentSongData) {
    updateMediaSession(currentSongData);
  }

  playPauseIcon.className = "fas fa-pause";
  cover.classList.add("playing");
  playStatus = true;

  const playPromise = audio.play();
  if (playPromise && typeof playPromise.then === "function") {
    playPromise
      .then(() => {
        if ("mediaSession" in navigator) {
          navigator.mediaSession.playbackState = "playing";
        }
        updatePositionState();
      })
      .catch((e) => {
        console.log("재생 오류:", e);
      });
  }
}

async function playSong(song, direction = null) {
  if (!song) return;

  syncSelectedSongUI(song.id, false);
  name.innerText = song.name;
  artist.innerText = song.artist;
  number.innerText = song.number;

  updateTitleMarquee(false);

  cover.classList.add("loaded");
  localStorage.setItem(STORAGE_KEY, song.id);
  updateBackdrop(song.cover);

  // 화면이 보이는 상태일 때만 슬라이드 전환 애니메이션 적용 (잠금화면 전환 지연 방지)
  const isDocHidden = document.hidden;
  if (!isDocHidden && (direction === "forward" || direction === "backward")) {
    if (slideTimeout1) clearTimeout(slideTimeout1);
    if (slideTimeout2) clearTimeout(slideTimeout2);

    const outClass = direction === "forward" ? "slide-out-left" : "slide-out-right";
    const inClass = direction === "forward" ? "slide-in-right" : "slide-in-left";

    cover.classList.remove("slide-out-left", "slide-in-right", "slide-out-right", "slide-in-left");

    requestAnimationFrame(() => {
      cover.classList.add(outClass);

      slideTimeout1 = setTimeout(() => {
        cover.setAttribute("src", song.cover);
        cover.classList.remove(outClass);
        cover.classList.add(inClass);

        slideTimeout2 = setTimeout(() => {
          cover.classList.remove(inClass);
        }, 220);
      }, 160);
    });
  } else {
    cover.classList.remove("slide-out-left", "slide-in-right", "slide-out-right", "slide-in-left");
    cover.setAttribute("src", song.cover);
  }

  updateMediaSession(song);
  await setAudioSource(song, true);
}

//*player control actions
playPauseIcon.addEventListener("click", () => {
  playPause();
});

function playPause() {
  if (playStatus === false) {
    const targetId = currentPlayingId || (songs[0] && songs[0].id);
    const currentSongData =
      (typeof songs !== "undefined" && songs.find((s) => Number(s.id) === Number(targetId))) ||
      (typeof songs !== "undefined" && songs[0]);

    if (!audio.src || audio.src === window.location.href) {
      if (currentSongData) {
        playSong(currentSongData);
        return;
      }
    }

    startPlayback(currentSongData);
  } else {
    playPauseIcon.className = "fa fa-play-circle";
    audio.pause();
    cover.classList.remove("playing");
    playStatus = false;
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = "paused";
    }
  }
}

//* sound volume control
const volume = document.querySelector(".sound-control input");
if (volume) {
  volume.addEventListener("change", () => {
    audio.volume = volume.value / 100;
  });
}

//*defining audio and song info
function timeFormat(time) {
  return Math.floor(time / 60) + ":" + ("0" + Math.floor(time % 60)).slice(-2);
}

audio.addEventListener("loadedmetadata", () => {
  const endTime = document.querySelector(".player span:last-child");
  durationInput.value = audio.currentTime;
  durationInput.setAttribute("max", audio.duration);
  currentTime.innerText = `${timeFormat(audio.currentTime)}`;
  if (endTime) {
    endTime.innerText = `${timeFormat(audio.duration)}`;
  }
  updatePositionState();
});

audio.addEventListener("timeupdate", () => {
  durationInput.value = audio.currentTime;
  currentTime.innerText = `${timeFormat(audio.currentTime)}`;
  const gauge = document.querySelector(".player div div");
  if (gauge && audio.duration) {
    gauge.style.left = `${(audio.currentTime / audio.duration) * 100}%`;
  }

  updatePositionState();
});

durationInput.addEventListener("change", () => {
  audio.currentTime = durationInput.value;
  updatePositionState();
});

//* 셔플(중복 없는 덱 셔플) 큐 관리 및 상태 저장
let isShuffle = false;
let shuffleQueue = [];
const shuffleBtn = document.getElementById("shuffle-btn");

function buildShuffleQueue(currentId) {
  const pool = songs.map((s) => Number(s.id)).filter((id) => id !== Number(currentId));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

function removeFromShuffleQueue(id) {
  const idx = shuffleQueue.indexOf(Number(id));
  if (idx !== -1) {
    shuffleQueue.splice(idx, 1);
  }
}

// 셔플 버튼 클릭 시 상태 토글 및 localStorage 저장
if (shuffleBtn) {
  shuffleBtn.addEventListener("click", () => {
    isShuffle = !isShuffle;
    shuffleBtn.classList.toggle("active", isShuffle);
    localStorage.setItem(SHUFFLE_STORAGE_KEY, isShuffle ? "true" : "false");

    if (isShuffle) {
      const currentId = currentPlayingId || (songs[0] && songs[0].id);
      shuffleQueue = buildShuffleQueue(currentId);
      showToast("셔플 재생 ON");
    } else {
      shuffleQueue = [];
      showToast("셔플 재생 OFF");
    }
  });
}

// 저장된 셔플 상태 복원
function restoreShuffleState(currentSongId) {
  const savedShuffle = localStorage.getItem(SHUFFLE_STORAGE_KEY);
  if (savedShuffle === "true") {
    isShuffle = true;
    if (shuffleBtn) shuffleBtn.classList.add("active");
    shuffleQueue = buildShuffleQueue(currentSongId);
  } else {
    isShuffle = false;
    if (shuffleBtn) shuffleBtn.classList.remove("active");
    shuffleQueue = [];
  }
}

//* ===================================================
//* 타이머 기능 (OFF -> 15분 -> 30분 -> 45분 -> 60분 -> OFF)
//* ===================================================
const timerBtn = document.getElementById("timer-btn");
const timerDisplay = document.getElementById("timer-display");
let timerInterval = null;
let timerRemainingSeconds = 0;
const timerOptions = [0, 15, 30, 45, 60];
let timerOptionIndex = 0;

function formatTimerDisplay(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  timerOptionIndex = 0;
  timerRemainingSeconds = 0;
  if (timerBtn) timerBtn.classList.remove("active");
  if (timerDisplay) {
    timerDisplay.classList.remove("active");
    timerDisplay.innerText = "";
  }
}

if (timerBtn) {
  timerBtn.addEventListener("click", () => {
    timerOptionIndex = (timerOptionIndex + 1) % timerOptions.length;
    const minutes = timerOptions[timerOptionIndex];

    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }

    if (minutes === 0) {
      stopTimer();
      showToast("타이머 OFF");
    } else {
      timerRemainingSeconds = minutes * 60;
      timerBtn.classList.add("active");
      if (timerDisplay) {
        timerDisplay.classList.add("active");
        timerDisplay.innerText = `남은 시간 ${formatTimerDisplay(timerRemainingSeconds)}`;
      }
      showToast(`${minutes}분 후 종료`);

      timerInterval = setInterval(() => {
        timerRemainingSeconds--;
        if (timerDisplay) {
          timerDisplay.innerText = `남은 시간 ${formatTimerDisplay(timerRemainingSeconds)}`;
        }

        if (timerRemainingSeconds <= 0) {
          stopTimer();
          if (playStatus) {
            playPause();
          }
          showToast("타이머가 완료되어 재생이 정지되었습니다.");
        }
      }, 1000);
    }
  });
}

//*skipping back/forward
const back = document.getElementById("backward");
const forward = document.getElementById("forward");
back.addEventListener("click", () => skipSong("backward"));
forward.addEventListener("click", () => skipSong("forward"));

audio.addEventListener("ended", () => skipSong("forward"));

function skipSong(direction) {
  if (typeof songs === "undefined" || songs.length === 0) return;

  const currentId = Number(currentPlayingId || (songs[0] && songs[0].id));
  const currentSongIdxInSongs = songs.findIndex((s) => Number(s.id) === currentId);

  if (direction === "forward" && isShuffle && songs.length > 1) {
    if (shuffleQueue.length === 0) {
      shuffleQueue = buildShuffleQueue(currentId);
    }

    const nextId = shuffleQueue.shift();
    const targetSong = songs.find((s) => Number(s.id) === Number(nextId));
    if (targetSong) {
      syncSelectedSongUI(targetSong.id, !document.hidden);
      playSong(targetSong, "forward");
    }
    return;
  }

  let targetSong = null;
  if (direction === "backward") {
    const prevIndex = currentSongIdxInSongs > 0 ? currentSongIdxInSongs - 1 : songs.length - 1;
    targetSong = songs[prevIndex];
  } else if (direction === "forward") {
    const nextIndex =
      currentSongIdxInSongs >= 0 && currentSongIdxInSongs < songs.length - 1
        ? currentSongIdxInSongs + 1
        : 0;
    targetSong = songs[nextIndex];
  }

  if (targetSong) {
    removeFromShuffleQueue(targetSong.id);
    syncSelectedSongUI(targetSong.id, !document.hidden);
    playSong(targetSong, direction);
  }
}

// 햄버거 메뉴 버튼 클릭 시 애니메이션 및 재생목록 토글 연동
const menuBtn = document.querySelector(".btn-menu");
if (menuBtn) {
  menuBtn.addEventListener("click", function () {
    this.classList.toggle("active");
  });
}

// 마지막 재생 곡 및 셔플 상태 복원 함수
async function restoreLastPlayedSong() {
  if (typeof songs === "undefined" || songs.length === 0) return;

  const savedSongId = localStorage.getItem(STORAGE_KEY);
  const targetSong = (savedSongId && songs.find((s) => Number(s.id) === Number(savedSongId))) || songs[0];

  currentPlayingId = Number(targetSong.id);
  cover.setAttribute("src", targetSong.cover);
  if (backdropImg) backdropImg.setAttribute("src", targetSong.cover);
  name.innerText = targetSong.name;
  artist.innerText = targetSong.artist;
  number.innerText = targetSong.number;

  updateTitleMarquee(true);
  restoreShuffleState(targetSong.id);
  await setAudioSource(targetSong, false);
  syncSelectedSongUI(targetSong.id, false);
  updateMediaSession(targetSong);
}

// 창 크기 및 화면 복귀 시 제목 marquee 상태 재계산
window.addEventListener("resize", () => updateTitleMarquee(false));
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    updateTitleMarquee(false);
    updatePositionState();
  }
});

// 페이지 진입 시 마지막 곡 및 셔플 상태 즉시 복원
restoreLastPlayedSong();
