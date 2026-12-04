/*
 * Orbit Player — motor único do player (v1.5)
 *
 * Cada página só declara o que quer tocar, via atributos no <body>:
 *
 *   <body data-playlist="rock-wins">        → playlist definida em playlists.json
 *   <body data-source="music" data-mode="search" data-autostart="false">
 *                                           → biblioteca inteira (start.html)
 *
 *   data-playlist   id da playlist em playlists.json
 *   data-source     "music" (music_map.txt) ou "podcast" (podcast_map.txt), quando não há playlist
 *   data-mode       "list" (padrão: lista sempre visível) ou "search" (lista só aparece ao pesquisar)
 *   data-autostart  "false" para não tocar sozinho; outra página chama OrbitPlayer.start()
 *
 * Os áudios SEMPRE vêm do music_map / podcast_map: as playlists só apontam
 * para eles (por pasta, artista ou caminho do arquivo).
 */
(function () {
    "use strict";

    // ================= CONFIG =================
    var MAPS = { music: "music_map.txt", podcast: "podcast_map.txt" };
    var PLAYLISTS_FILE = "playlists.json";
    var PREV_RESTART_SECONDS = 3;   // "Prev" depois de 3s reinicia a faixa atual
    var MAX_CONSECUTIVE_ERRORS = 5; // evita loop infinito se vários arquivos estiverem quebrados

    var body = document.body;
    var cfg = {
        playlistId: body.dataset.playlist || "",
        source:     body.dataset.source || "music",
        mode:       body.dataset.mode || "list",
        autostart:  body.dataset.autostart !== "false"
    };

    // ================= ELEMENTOS =================
    var ul           = document.getElementById("results");
    var audio        = document.getElementById("audioPlayer");
    var searchInput  = document.getElementById("search");
    var statusEl     = document.getElementById("status");
    var titleEl      = document.getElementById("tituloMusica");
    var repeatButton = document.getElementById("repeatButton");

    // ================= ESTADO =================
    var tracks = [];        // [{title, url, key}] — key = título normalizado (busca)
    var items = [];         // <li> correspondentes a cada faixa
    var queue = [];         // fila embaralhada de índices ainda não tocados
    var history = [];       // índices tocados, em ordem
    var historyPos = -1;    // posição atual dentro de history
    var current = -1;
    var started = false;
    var ready = false;
    var errorCount = 0;

    // ================= UTILIDADES =================
    function normalize(str) {
        return String(str).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    }

    // Codifica cada pedaço do caminho (espaços, acentos, #, ?, %) sem estragar as barras
    function toSrc(url) {
        return url.split("/").map(encodeURIComponent).join("/");
    }

    function setStatus(msg) {
        if (statusEl) statusEl.textContent = msg || "";
    }

    function splitTitle(title) {
        var i = title.indexOf(" - ");
        return i === -1
            ? { artist: "", song: title }
            : { artist: title.slice(0, i), song: title.slice(i + 3) };
    }

    function fetchJSON(path) {
        // no-cache = revalida com o servidor (pega atualizações do map sem baixar tudo de novo à toa)
        return fetch(path, { cache: "no-cache" }).then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status + " ao buscar " + path);
            return r.text();
        }).then(function (text) {
            return JSON.parse(text.replace(/^﻿/, ""));   // tolera BOM
        });
    }

    function shuffle(arr) {
        for (var i = arr.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        }
        return arr;
    }

    // ================= MONTAR A PLAYLIST A PARTIR DO MAP =================
    // Regras aceitas em playlists.json (podem ser combinadas):
    //   folders: ["rock"]                   → todas as faixas de music/rock/
    //   artists: ["Cigarettes After Sex"]   → artista no título (antes do " - ", inclui feats)
    //   tracks:  ["music/rap/xyz.mp3", ...] → faixas específicas (caminho do arquivo no map)
    function buildTracks(map, def) {
        var valid = map.filter(function (t) { return t && t.title && t.url; });
        if (!def) return valid;

        var picked = [];
        var seen = {};
        function add(t) {
            var k = t.url.toLowerCase();
            if (!seen[k]) { seen[k] = true; picked.push(t); }
        }

        var folders = (def.folders || []).map(normalize);
        var artists = (def.artists || []).map(normalize);

        if (folders.length || artists.length) {
            valid.forEach(function (t) {
                var folder = normalize(t.url.split("/")[1] || "");
                var artist = normalize(splitTitle(t.title).artist || t.title);
                if (folders.indexOf(folder) !== -1 ||
                    artists.some(function (a) { return artist.indexOf(a) !== -1; })) {
                    add(t);
                }
            });
        }

        if (def.tracks && def.tracks.length) {
            var byUrl = {};
            valid.forEach(function (t) { byUrl[t.url.toLowerCase()] = t; });
            var missing = [];
            def.tracks.forEach(function (path) {
                var t = byUrl[String(path).toLowerCase()];
                if (t) add(t); else missing.push(path);
            });
            if (missing.length) {
                console.warn("[Orbit] " + missing.length + " faixa(s) da playlist não estão no map e foram ignoradas:", missing);
            }
        }
        return picked;
    }

    // ================= LISTA =================
    function renderList() {
        var frag = document.createDocumentFragment();
        items = tracks.map(function (t, i) {
            var li = document.createElement("li");
            var a = document.createElement("a");
            a.href = "#";
            a.textContent = t.title;
            a.dataset.index = i;
            li.appendChild(a);
            frag.appendChild(li);
            return li;
        });
        ul.innerHTML = "";
        ul.appendChild(frag);
        applySearch();
    }

    // um único listener para a lista inteira (em vez de um por música)
    if (ul) {
        ul.addEventListener("click", function (e) {
            var a = e.target.closest("a[data-index]");
            if (!a) return;
            e.preventDefault();
            playIndex(Number(a.dataset.index), true);
        });
    }

    function applySearch() {
        if (!ul) return;
        var filter = searchInput ? normalize(searchInput.value) : "";
        var visible = 0;
        for (var i = 0; i < items.length; i++) {
            var match = !filter || tracks[i].key.indexOf(filter) !== -1;
            items[i].hidden = !match;
            if (match) visible++;
        }
        if (cfg.mode === "search") {
            ul.style.display = filter ? "block" : "none";
        } else {
            ul.style.display = "block";
        }
        if (filter && visible === 0) setStatus("Nenhum resultado.");
        else if (statusEl && statusEl.textContent === "Nenhum resultado.") setStatus("");
    }

    if (searchInput) {
        searchInput.addEventListener("input", applySearch);   // cobre digitar, colar e apagar
    }

    function markPlaying(index) {
        if (items[current]) items[current].classList.remove("playing");
        if (items[index]) items[index].classList.add("playing");
    }

    // ================= REPRODUÇÃO =================
    // UM ÚNICO <audio> o tempo todo. No Android, a notificação da tela bloqueada
    // (media session) pertence ao player que o usuário tocou; trocar de elemento com
    // a tela apagada faz o Chrome cortar o novo player em poucos segundos.
    //
    // Para a troca de faixa não depender de rede com a tela apagada, a PRÓXIMA faixa
    // é baixada inteira para a memória (Blob) enquanto a atual toca. No fim, o mesmo
    // <audio> só troca o src para esse Blob: começa na hora, sem esperar a internet.
    var PREFETCH_MAX_BYTES = 120 * 1024 * 1024;   // acima disso (podcast enorme) usa a rede direto
    var prefetch = { index: -1, controller: null, blobUrl: null };
    var prefetchRetryAt = 0;       // após uma falha (ex.: sem sinal), espera antes de tentar de novo
    var currentBlobUrl = null;     // Blob da faixa tocando agora (liberado na troca)

    function refillQueue() {
        queue = shuffle(tracks.map(function (_, i) { return i; }));
        // não repete a faixa atual logo na virada da fila
        if (queue.length > 1 && queue[queue.length - 1] === current) {
            queue.unshift(queue.pop());
        }
    }

    function nextFromQueue() {
        if (queue.length === 0) refillQueue();
        return queue.pop();
    }

    // qual faixa vem depois da atual, sem consumir a fila
    function peekNextIndex() {
        if (historyPos < history.length - 1) return history[historyPos + 1];
        if (queue.length === 0) refillQueue();
        return queue[queue.length - 1];
    }

    function cancelPrefetch() {
        if (prefetch.controller) prefetch.controller.abort();
        if (prefetch.blobUrl) URL.revokeObjectURL(prefetch.blobUrl);
        prefetch = { index: -1, controller: null, blobUrl: null };
    }

    // Quando baixar a próxima:
    //  - música (até 10 min): depois de 10s tocando (pular no começo não gasta dados)
    //  - faixa longa (podcast): nos últimos 5 min, para não segurar memória por meia hora
    function maybePrefetch() {
        if (audio.loop || prefetch.index !== -1 || tracks.length < 2) return;
        if (Date.now() < prefetchRetryAt) return;
        var d = audio.duration, t = audio.currentTime;
        if (!isFinite(d) || t < 10) return;
        if (d > 600 && d - t > 300) return;
        var idx = peekNextIndex();
        if (idx === undefined || idx === current) return;
        startPrefetch(idx);
    }

    function startPrefetch(idx) {
        var ctrl = new AbortController();
        prefetch = { index: idx, controller: ctrl, blobUrl: null };
        var mine = prefetch;

        fetch(toSrc(tracks[idx].url), { signal: ctrl.signal })
            .then(function (r) {
                if (!r.ok) {
                    var err = new Error("HTTP " + r.status);
                    err.missing = r.status === 404 || r.status === 410;
                    throw err;
                }
                var len = Number(r.headers.get("content-length")) || 0;
                if (len > PREFETCH_MAX_BYTES) {
                    ctrl.abort();
                    mine.controller = null;    // fica marcado; na hora toca pela rede
                    return null;
                }
                return r.blob();
            })
            .then(function (blob) {
                if (!blob || prefetch !== mine) return;
                mine.blobUrl = URL.createObjectURL(blob);
                mine.controller = null;
            })
            .catch(function (e) {
                if (e.name === "AbortError" || prefetch !== mine) return;
                console.warn("[Orbit] Pré-carregamento falhou:", tracks[idx].url, e.message);
                prefetch = { index: -1, controller: null, blobUrl: null };
                if (e.missing && queue[queue.length - 1] === idx) {
                    // arquivo não existe: tira da fila agora e já pré-carrega a seguinte,
                    // em vez de descobrir o erro na hora da troca (com a tela apagada)
                    queue.pop();
                    prefetchRetryAt = 0;
                } else {
                    prefetchRetryAt = Date.now() + 8000;   // sem sinal etc.: tenta de novo depois
                }
            });
    }

    function startPlayback() {
        var p = audio.play();
        if (p && p.catch) {
            p.catch(function (e) {
                if (e.name === "NotAllowedError") {
                    setStatus("Toque no play (ou em uma música) para começar.");
                } else if (e.name !== "AbortError") {   // AbortError = trocou de faixa antes de começar, normal
                    console.warn("[Orbit] Erro ao tocar:", e);
                }
            });
        }
    }

    function load(index) {
        var t = tracks[index];
        if (!t) return;
        markPlaying(index);
        current = index;
        showTitle(t.title);

        var src;
        if (prefetch.index === index && prefetch.blobUrl) {
            src = prefetch.blobUrl;
            prefetch.blobUrl = null;            // agora pertence à faixa atual
        } else {
            src = toSrc(t.url);
        }
        cancelPrefetch();
        prefetchRetryAt = 0;

        var oldBlob = currentBlobUrl;
        currentBlobUrl = src.indexOf("blob:") === 0 ? src : null;

        audio.src = src;
        startPlayback();
        if (hasMediaSession) navigator.mediaSession.playbackState = "playing";
        if (oldBlob) URL.revokeObjectURL(oldBlob);   // libera a memória da faixa anterior
    }

    // fromUser = clique na lista: entra no histórico e sai da fila
    function playIndex(index, fromUser) {
        if (index < 0 || index >= tracks.length) return;
        started = true;   // escolha manual conta como início (start() não atropela depois)
        history = history.slice(0, historyPos + 1);
        history.push(index);
        historyPos = history.length - 1;
        if (fromUser) {
            var q = queue.indexOf(index);
            if (q !== -1) queue.splice(q, 1);
        }
        load(index);
    }

    function next() {
        if (!tracks.length) return;
        if (historyPos < history.length - 1) {     // voltou com Prev? avança pelo histórico
            historyPos++;
            load(history[historyPos]);
        } else {
            playIndex(nextFromQueue(), false);
        }
    }

    function prev() {
        if (!tracks.length) return;
        if (audio.currentTime > PREV_RESTART_SECONDS || historyPos <= 0) {
            audio.currentTime = 0;
            audio.play().catch(function () {});
            return;
        }
        historyPos--;
        load(history[historyPos]);
    }

    // ================= REPEAT =================
    // audio.loop faz o próprio navegador repetir: o evento "ended" nem dispara,
    // então não há como outra rotina trocar de música no meio (era o bug antigo).
    var isRepeat = false;
    try { isRepeat = localStorage.getItem("orbit.repeat") === "1"; } catch (e) {}

    function setRepeat(on) {
        isRepeat = on;
        audio.loop = on;
        if (on) cancelPrefetch();   // repetindo, não há "próxima" para baixar
        if (repeatButton) {
            repeatButton.textContent = on ? "Repeat On" : "Repeat Off";
            repeatButton.setAttribute("aria-pressed", on ? "true" : "false");
        }
        try { localStorage.setItem("orbit.repeat", on ? "1" : "0"); } catch (e) {}
    }

    if (repeatButton) {
        repeatButton.addEventListener("click", function () { setRepeat(!isRepeat); });
    }

    // ================= TÍTULO / MEDIA SESSION =================
    var hasMediaSession = "mediaSession" in navigator;

    function showTitle(title) {
        var parts = splitTitle(title);
        if (titleEl) titleEl.textContent = title;
        document.title = "Orbit Player - " + parts.song;

        if (hasMediaSession && window.MediaMetadata) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: parts.song,
                artist: parts.artist,
                album: cfg.playlistName || "Orbit Player",
                artwork: [{ src: "img/orbit_ico_blue.png", sizes: "512x512", type: "image/png" }]
            });
        }
    }

    // barra de progresso na notificação / tela de bloqueio
    function updatePositionState() {
        if (!hasMediaSession || !navigator.mediaSession.setPositionState) return;
        var d = audio.duration;
        if (!isFinite(d) || d <= 0) return;
        try {
            navigator.mediaSession.setPositionState({
                duration: d,
                playbackRate: audio.playbackRate || 1,
                position: Math.min(audio.currentTime, d)
            });
        } catch (e) {}
    }

    function resume() {
        if (audio.ended || !audio.getAttribute("src")) next();
        else audio.play().catch(function () {});
    }

    if (hasMediaSession) {
        var handlers = {
            nexttrack: next,
            previoustrack: prev,
            play: resume,
            pause: function () { audio.pause(); },
            seekto: function (d) {
                if (d.fastSeek && "fastSeek" in audio) audio.fastSeek(d.seekTime);
                else audio.currentTime = d.seekTime;
                updatePositionState();
            },
            seekbackward: function (d) {
                audio.currentTime = Math.max(audio.currentTime - (d.seekOffset || 10), 0);
                updatePositionState();
            },
            seekforward: function (d) {
                audio.currentTime = Math.min(audio.currentTime + (d.seekOffset || 10), audio.duration || Infinity);
                updatePositionState();
            }
        };
        Object.keys(handlers).forEach(function (action) {
            try { navigator.mediaSession.setActionHandler(action, handlers[action]); } catch (e) {}
        });
    }

    // ================= EVENTOS DO ÁUDIO =================
    audio.addEventListener("ended", function () {
        if (!audio.loop) next();   // troca o src no mesmo instante, no mesmo elemento
    });

    audio.addEventListener("timeupdate", maybePrefetch);

    audio.addEventListener("playing", function () {
        errorCount = 0;
        setStatus("");
        if (hasMediaSession) navigator.mediaSession.playbackState = "playing";
        updatePositionState();
    });

    audio.addEventListener("pause", function () {
        if (hasMediaSession && !audio.ended) navigator.mediaSession.playbackState = "paused";
    });

    audio.addEventListener("loadedmetadata", updatePositionState);
    audio.addEventListener("seeked", updatePositionState);

    audio.addEventListener("error", function () {
        if (!audio.getAttribute("src")) return;
        errorCount++;
        var t = tracks[current];
        console.warn("[Orbit] Não abriu:", t && t.url);
        if (errorCount >= MAX_CONSECUTIVE_ERRORS) {
            setStatus("Vários arquivos seguidos não abriram. Confira os caminhos no music_map.");
            return;
        }
        setStatus("Não consegui abrir \"" + (t ? t.title : "") + "\". Pulando...");
        // com a tela apagada os timers do navegador ficam lentos ou parados: pula na hora
        if (document.hidden) next();
        else setTimeout(next, 1200);
    });

    // Se a página voltar a ficar visível e a música tiver terminado sem avançar, retoma
    document.addEventListener("visibilitychange", function () {
        if (!document.hidden && started && audio.ended && !audio.loop) next();
    });

    // ================= INICIALIZAÇÃO =================
    function begin() {
        if (started || !ready || !tracks.length) return;
        started = true;
        next();
    }

    function init() {
        if (!ul || !audio) return;
        setRepeat(isRepeat);
        setStatus("Carregando...");

        var defPromise = cfg.playlistId
            ? fetchJSON(PLAYLISTS_FILE).then(function (all) {
                var def = all[cfg.playlistId];
                if (!def) throw new Error('playlist "' + cfg.playlistId + '" não existe em ' + PLAYLISTS_FILE);
                return def;
            })
            : Promise.resolve(null);

        defPromise.then(function (def) {
            var source = (def && def.source) || cfg.source;
            if (def) {
                cfg.playlistName = def.name;
                if (searchInput && def.placeholder) searchInput.placeholder = def.placeholder;
            }
            return fetchJSON(MAPS[source] || MAPS.music).then(function (map) {
                return buildTracks(map, def);
            });
        }).then(function (list) {
            tracks = list.map(function (t) {
                return { title: t.title, url: t.url, key: normalize(t.title) };
            });
            if (!tracks.length) {
                setStatus("Nenhuma faixa encontrada para esta playlist.");
                return;
            }
            setStatus("");
            renderList();
            ready = true;
            if (cfg.autostart) begin();
        }).catch(function (err) {
            console.error(err);
            setStatus("Erro ao carregar: " + err.message +
                (location.protocol === "file:" ? " (abra por um servidor local ou pelo GitHub Pages)" : ""));
        });
    }

    // API pública: onclick="skipSong()" / "prevSong()" continuam funcionando,
    // e o login chama OrbitPlayer.start() depois de autenticar.
    window.skipSong = next;
    window.prevSong = prev;
    window.OrbitPlayer = {
        start: function () { cfg.autostart = true; begin(); },
        next: next,
        prev: prev,
        setRepeat: setRepeat,
        // diagnóstico (console do navegador): OrbitPlayer.state()
        state: function () {
            return {
                tocando: tracks[current] && tracks[current].title,
                src: audio.currentSrc,
                proxima: prefetch.index !== -1 && tracks[prefetch.index] ? tracks[prefetch.index].title : null,
                proximaEmMemoria: !!prefetch.blobUrl
            };
        }
    };

    document.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    init();
})();
