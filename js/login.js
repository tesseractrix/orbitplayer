import { auth } from "./firebase-config.js";

import {
    signInWithEmailAndPassword,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

const loginArea  = document.getElementById("login-area");
const playerArea = document.getElementById("player-area");
const emailInput = document.getElementById("email");
const senhaInput = document.getElementById("senha");

/*
 * Botão Entrar (e tecla Enter nos campos)
 */
window.login = async function () {

    const email = emailInput.value.trim();
    const senha = senhaInput.value;

    if (!email || !senha) {
        alert("Preencha e-mail e senha");
        return;
    }

    try {
        await signInWithEmailAndPassword(auth, email, senha);
    } catch (erro) {
        console.error("Erro de login:", erro);
        alert("Email ou senha inválidos");
    }

};

[emailInput, senhaInput].forEach((input) => {
    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") window.login();
    });
});

/*
 * Controle de acesso: só mostra e toca o player depois do login
 */
onAuthStateChanged(auth, (user) => {

    loginArea.style.display  = user ? "none"  : "block";
    playerArea.style.display = user ? "block" : "none";

    if (user) {
        window.OrbitPlayer?.start();
    } else {
        document.getElementById("audioPlayer")?.pause();
    }

});
