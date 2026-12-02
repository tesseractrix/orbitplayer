import { app, auth } from "./firebase-config.js";

import {
    getFirestore,
    collection,
    addDoc,
    getDocs,
    deleteDoc,
    doc
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";

// firebase-config.js nunca exportou `db` — o import antigo quebrava o módulo inteiro
const db = getFirestore(app);

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

/*
 * Criar playlist
 */
window.createPlaylist = async function () {

    const user = auth.currentUser;

    if (!user) {
        alert("Usuário não autenticado");
        return;
    }

    const input =
        document.getElementById("playlistName");

    const playlistName =
        input.value.trim();

    if (!playlistName) {
        alert("Digite um nome para a playlist");
        return;
    }

    try {

        await addDoc(
            collection(
                db,
                "users",
                user.uid,
                "playlists"
            ),
            {
                name: playlistName,
                songs: [],
                createdAt: Date.now()
            }
        );

        input.value = "";

        loadPlaylists();

    } catch (error) {

        console.error(
            "Erro ao criar playlist:",
            error
        );

        alert(
            "Erro ao criar playlist."
        );

    }

};

/*
 * Carregar playlists
 */
window.loadPlaylists = async function () {

    const user = auth.currentUser;

    if (!user) return;

    try {

        const snapshot = await getDocs(
            collection(
                db,
                "users",
                user.uid,
                "playlists"
            )
        );

        const playlistList =
            document.getElementById(
                "playlistList"
            );

        playlistList.innerHTML = "";

        snapshot.forEach((playlistDoc) => {

            const playlist =
                playlistDoc.data();

            const li =
                document.createElement("li");

            // textContent em vez de innerHTML: um nome como <img onerror=...> não vira código
            const name = document.createElement("span");
            name.textContent = playlist.name;

            const del = document.createElement("button");
            del.textContent = "🗑";
            del.style.cssText = "margin-left:10px; padding:4px 8px;";
            del.addEventListener("click", () => deletePlaylist(playlistDoc.id));

            li.append(name, del);

            playlistList.appendChild(li);

        });

    } catch (error) {

        console.error(
            "Erro ao carregar playlists:",
            error
        );

    }

};

/*
 * Excluir playlist
 */
window.deletePlaylist = async function (
    playlistId
) {

    const user = auth.currentUser;

    if (!user) return;

    const confirmar = confirm(
        "Deseja excluir esta playlist?"
    );

    if (!confirmar) return;

    try {

        await deleteDoc(
            doc(
                db,
                "users",
                user.uid,
                "playlists",
                playlistId
            )
        );

        loadPlaylists();

    } catch (error) {

        console.error(
            "Erro ao excluir playlist:",
            error
        );

        alert(
            "Não foi possível excluir."
        );

    }

};

/*
 * Quando usuário logar
 */
onAuthStateChanged(auth, (user) => {

    if (user) {

        loadPlaylists();

    }

});