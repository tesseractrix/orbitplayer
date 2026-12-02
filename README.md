# 🎧 Orbit Player

Player de música e podcasts pessoal, no estilo Spotify, feito só com HTML, CSS e JavaScript e hospedado no **GitHub Pages**.

Não tem servidor, banco de músicas nem etapa de build: o site lê dois arquivos de índice (`music_map.txt` e `podcast_map.txt`) e toca os áudios direto do repositório.

**Versão atual:** 1.5 · [Ver novidades](news.html)

---

## ✨ Funcionalidades

- 🔐 Login com Firebase Authentication (página inicial)
- 🔀 Shuffle sem repetir nenhuma faixa até a playlist inteira tocar
- 🔁 Repeat da faixa atual, que continua ligado quando você volta ao site
- ⏮️ Prev e ⏭️ Skip com histórico (Prev depois de 3 segundos reinicia a faixa)
- 🔎 Busca que ignora acentos e maiúsculas
- 🎵 Destaque da música que está tocando
- 📱 Controles na tela de bloqueio e em fones Bluetooth (Media Session)
- 🛟 Pula sozinho arquivos que não abrem
- 📚 Playlists editoriais e podcasts montados a partir dos maps

---

## 📁 Estrutura

```
orbitplayer/
├── start.html                 # Login + biblioteca completa (busca em todas as músicas)
├── explore.html               # Vitrine de playlists e podcasts
├── news.html                  # Histórico de versões
├── meditation.html            # Podcast de meditação
├── playlist_*.html            # Uma página por playlist
│
├── music_map.txt              # Índice de todas as músicas
├── podcast_map.txt            # Índice de todos os podcasts
├── playlists.json             # Definição das playlists
│
├── js/
│   ├── script.js              # Motor do player (usado por todas as páginas)
│   ├── login.js               # Login na start.html
│   ├── auth.js                # Proteção opcional de página (redireciona sem login)
│   ├── firebase-config.js     # Configuração do Firebase
│   └── playlist.js            # Playlists do usuário no Firestore
│
├── css/styles.css
├── img/                       # Logos e capas
├── music/<gênero>/*.mp3       # Áudios das músicas
├── podcasts/<tema>/*.mp3      # Áudios dos podcasts
│
└── tools/validar_orbit.py     # Validador para rodar no PC
```

---

## 🗺️ Os maps

`music_map.txt` e `podcast_map.txt` são a **única fonte dos áudios**. Cada linha liga um título a um arquivo:

```json
[
{"title": "Cigarettes After Sex - Crush", "url": "music/indie/Cigarettes After Sex - Crush.mp3"},
{"title": "Kansas - Dust in the wind", "url": "music/rock/Kansas - Dust in the wind.mp3"}
]
```

- Escreva o `title` como **`Artista - Música`**. O player separa artista e música pelo ` - ` (para a aba do navegador, a tela de bloqueio e o filtro por artista).
- A `url` precisa ser **idêntica** ao caminho do arquivo, com as mesmas maiúsculas e minúsculas. O GitHub Pages diferencia `Song.mp3` de `song.mp3`.
- A pasta logo depois de `music/` é o **gênero**, usado pelas playlists por pasta.

### Adicionar uma música

1. Coloque o `.mp3` em `music/<gênero>/`.
2. Adicione a linha no `music_map.txt`.
3. Pronto: ela já aparece na busca da `start.html` e em qualquer playlist que use aquela pasta ou aquele artista.

---

## 📜 Playlists (`playlists.json`)

Cada playlist é uma entrada no `playlists.json`. Ela pode juntar três tipos de regra:

| Regra | O que faz | Exemplo |
|---|---|---|
| `folders` | Todas as faixas de uma ou mais pastas | `["rock"]` |
| `artists` | Faixas cujo artista contém o texto (inclui feats) | `["Cigarettes After Sex"]` |
| `tracks` | Faixas escolhidas a dedo, pelo caminho no map | `["music/rap/3030 - Fé.mp3"]` |

Outros campos:

| Campo | Obrigatório | Descrição |
|---|---|---|
| `name` | sim | Nome exibido na aba e na tela de bloqueio |
| `source` | sim | `"music"` (music_map) ou `"podcast"` (podcast_map) |
| `placeholder` | não | Texto da caixa de busca |

```json
{
  "rock-wins": {
    "name": "Rock Wins",
    "source": "music",
    "folders": ["rock"]
  },
  "cigarettes-after-sex": {
    "name": "Cigarettes After Sex",
    "source": "music",
    "artists": ["Cigarettes After Sex"],
    "placeholder": "Search music in 100% Cigarettes..."
  },
  "meditation": {
    "name": "Meditation",
    "source": "podcast",
    "folders": ["meditation"]
  }
}
```

Uma faixa em `tracks` que não existe no map é **ignorada**, e o console do navegador mostra um aviso. Se depois ela for adicionada ao map, volta a tocar sozinha.

### Criar uma playlist nova

1. Adicione a entrada no `playlists.json` (por exemplo, `"minha-playlist"`).
2. Copie qualquer `playlist_*.html`, renomeie para `playlist_minha-playlist.html` e troque só o atributo do `<body>`:

   ```html
   <body data-playlist="minha-playlist">
   ```

3. Adicione a capa e o link no `explore.html`.

Não liste músicas dentro do HTML: a página só diz **qual** playlist carregar.

---

## ⚙️ Como as páginas configuram o player

Todas as páginas usam o mesmo `js/script.js`. Quem configura o comportamento são os atributos do `<body>`:

| Atributo | Valores | Padrão | Uso |
|---|---|---|---|
| `data-playlist` | id do `playlists.json` | — | Carrega uma playlist |
| `data-source` | `music` / `podcast` | `music` | Biblioteca inteira, quando não há playlist |
| `data-mode` | `list` / `search` | `list` | `search` esconde a lista até o usuário pesquisar |
| `data-autostart` | `false` | toca sozinho | Espera alguém chamar `OrbitPlayer.start()` |

A `start.html` usa `data-source="music" data-mode="search" data-autostart="false"`. O `login.js` chama `OrbitPlayer.start()` depois que o usuário entra.

A página precisa ter estes elementos (todas as `playlist_*.html` já têm):
`#search`, `#status`, `#results`, `#repeatButton`, `#tituloMusica` e `#audioPlayer`.

---

## 🔐 Login (Firebase)

- O login fica na `start.html` (`js/login.js`). O player só aparece e começa a tocar depois de entrar.
- O domínio do GitHub Pages precisa estar em **Firebase Console → Authentication → Settings → Authorized domains**.
- A `apiKey` do `firebase-config.js` é pública por natureza: quem protege os dados são as regras do Firebase, não a chave.
- As páginas de playlist **não exigem login**. Para exigir, adicione antes do `</body>`:

  ```html
  <script type="module" src="js/auth.js"></script>
  ```

> Os `.mp3` ficam públicos no repositório. O login controla a interface, não o acesso direto aos arquivos.

---

## 🧪 Validador

Antes de subir alterações nos maps ou nas playlists, rode na raiz do repositório:

```bash
python tools/validar_orbit.py
```

Ele confere:

- se os maps e o `playlists.json` são JSON válidos
- entradas duplicadas nos maps
- se cada arquivo do map existe no disco, **com as maiúsculas exatas**
- `.mp3` que estão no disco mas fora dos maps
- faixas de playlists que não estão no map
- se cada playlist tem a sua página `.html`

O script roda só no seu PC: o site não depende dele.

---

## 🚀 Rodar e publicar

**No GitHub Pages:** faça o commit e o push. O site atualiza em cerca de 1 minuto. O GitHub guarda cópias dos arquivos por cerca de 10 minutos, mas o player pede ao navegador para conferir se os maps mudaram.

**No PC:** abrir o HTML direto (`file://`) não funciona, porque o navegador bloqueia a leitura dos maps. Use um servidor local:

```bash
python -m http.server 8000
```

Depois abra `http://localhost:8000/start.html`.

### Limites do GitHub

- Cada arquivo pode ter no máximo **100 MB**.
- O tamanho recomendado para um site do GitHub Pages é até **1 GB**.
- O tráfego recomendado é até **100 GB por mês**.

Se a biblioteca crescer além disso, os áudios podem ir para outro armazenamento, e a `url` do map passa a ser o endereço completo do arquivo.

---

## 🗒️ Versões

| Versão | Destaques |
|---|---|
| **1.5** | Repeat corrigido, playlists lidas dos maps (`playlists.json`), shuffle sem repetição, histórico de Prev/Skip, pula arquivos quebrados, player só toca após login |
| 1.4.2 | Login com Firebase |
| 1.4.1 | Estrutura, random/repeat e buffer otimizados |
| 1.4 | Controles de mídia no celular, busca melhorada, repeat, faixa anterior |
| 1.3 | Podcasts, página Explore, playlists editoriais |

Histórico completo em [`news.html`](news.html).

---

© 2026 Marcelo de Lima · Projeto pessoal
