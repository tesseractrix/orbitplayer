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
    function nextFromQueue() {
        if (queue.length === 0) {
            queue = shuffle(tracks.map(function (_, i) { return i; }));
            // não repete a faixa atual logo na virada da fila
            if (queue.length > 1 && queue[queue.length - 1] === current) {
                queue.unshift(queue.pop());
            }
        }
        return queue.pop();
    }

    function load(index) {
        var t = tracks[index];
        if (!t) return;
        markPlaying(index);
        current = index;

        audio.src = toSrc(t.url);
        showTitle(t.title);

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
        if (repeatButton) {
            repeatButton.textContent = on ? "Repeat On" : "Repeat Off";
            repeatButton.setAttribute("aria-pressed", on ? "true" : "false");
        }
        try { localStorage.setItem("orbit.repeat", on ? "1" : "0"); } catch (e) {}
    }

    if (repeatButton) {
        repeatButton.addEventListener("click", function () { setRepeat(!isRepeat); });
    }
    setRepeat(isRepeat);

    // ================= TÍTULO / MEDIA SESSION =================
    function showTitle(title) {
        var parts = splitTitle(title);
        if (titleEl) titleEl.textContent = title;
        document.title = "Orbit Player - " + parts.song;

        if ("mediaSession" in navigator && window.MediaMetadata) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: parts.song,
                artist: parts.artist,
                album: cfg.playlistName || "Orbit Player",
                artwork: [{ src: "img/orbit_ico_blue.png", sizes: "512x512", type: "image/png" }]
            });
        }
    }

    if ("mediaSession" in navigator) {
        var handlers = {
            nexttrack: next,
            previoustrack: prev,
            play: function () { audio.play().catch(function () {}); },
            pause: function () { audio.pause(); }
        };
        Object.keys(handlers).forEach(function (action) {
            try { navigator.mediaSession.setActionHandler(action, handlers[action]); } catch (e) {}
        });
    }

    // ================= EVENTOS DO ÁUDIO =================
    audio.addEventListener("ended", function () {
        if (!audio.loop) next();   // com repeat ligado este evento nem chega aqui
    });

    audio.addEventListener("playing", function () {
        errorCount = 0;
        setStatus("");
    });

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
        setTimeout(next, 1200);
    });

    // ================= INICIALIZAÇÃO =================
    function begin() {
        if (started || !ready || !tracks.length) return;
        started = true;
        next();
    }

    function init() {
        if (!ul || !audio) return;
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
        setRepeat: setRepeat
    };

    document.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    init();
})();
