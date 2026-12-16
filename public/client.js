const socket = io();

const homePage = document.getElementById('homePage');
const pseudoInput = document.getElementById('pseudoInput');
const btnMaitre = document.getElementById('btnMaitre');
const btnJoueur = document.getElementById('btnJoueur');
const qrCodeDiv = document.getElementById('qrCode');
const maitrePage = document.getElementById('maitrePage');
const joueurPage = document.getElementById('joueurPage');
const playersList = document.getElementById('playersList');
const avatarsContainer = document.getElementById('avatarsContainer');
const codeLabel = document.getElementById('codeLabel');
const codeInput = document.getElementById('codeInput');
const labelInput = document.getElementById('labelSelectionnetonavatar');
const errorCodeDiv = document.getElementById('errorCodeDiv');
let selectedAvatar = null;
let maitreCode = null;
let joueurPseudo = null;
let joueurAvatar = null;
let isQuizzStarted = false;

let btnRetour, btnCreerPartie, parametresPage, btnRetourJoueur, btnDemarrer, pageJeuMaitre;
let themeImages = {};
let joueursLobby = [];
let roundAnswer = "";
let roundComplement = "";
let currentLobbyCode = null; // Pour page joueur
let pseudoRechercheEnCours = null;
let joueurResponseSent = "";
let timerInterval = null;
let historiqueImporte = [];
let derniereQuestionAffichee = false;
let themeQuestionActuelle = '';

// Normaliser le pseudo comme le fait le serveur.
function normaliserPseudoClient(pseudo) {
  return String(pseudo || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Construire une clé de stockage propre à un joueur et à un lobby.
function cleJetonReconnexion(code, pseudo) {
  return `fur_jeton_${code}_${encodeURIComponent(
    normaliserPseudoClient(pseudo)
  )}`;
}

// Supprimer le jeton d'un joueur.
function supprimerJetonReconnexion(code, pseudo) {
  if (!code || !pseudo) return;

  localStorage.removeItem(cleJetonReconnexion(code, pseudo));
}

// Ouvrir le parcours habituel de connexion d'un joueur.
function ouvrirPageJoueur(pseudo) {
  pseudoInput.value = pseudo;

  homePage.style.display = "none";
  joueurPage.style.display = "flex";

  codeInput.value = '';
  avatarsContainer.innerHTML = '';
  errorCodeDiv.innerText = '';

  isQuizzStarted = false;
  selectedAvatar = null;

  // Afficher uniquement le champ code et le bouton Retour.
  codeInput.style.display = "";
  errorCodeDiv.style.display = "";
  labelInput.style.display = "none";

  // Réinitialiser la position du bouton Retour.
  joueurPage.appendChild(btnRetourJoueur);
  btnRetourJoueur.style.display = "inline-block";
  btnRetourJoueur.style.marginTop = "38px";
  btnRetourJoueur.style.marginBottom = "";
}


// Reconnecter directement un joueur à un lobby existant.
function lancerReconnexion(pseudo, code) {
  const cleJeton = cleJetonReconnexion(code, pseudo);
  const jeton = localStorage.getItem(cleJeton);

  if (!jeton) {
    alert(
      "Aucun jeton de reconnexion n'est disponible sur cet appareil."
    );
    return;
  }

  joueurPseudo = pseudo;
  currentLobbyCode = code;
  codeInput.value = code;

  homePage.style.display = "none";
  joueurPage.style.display = "flex";

  // Ne pas afficher les contrôles de connexion ou de sélection.
  avatarsContainer.innerHTML = "";
  codeInput.style.display = "none";
  errorCodeDiv.style.display = "none";
  labelInput.style.display = "none";
  btnRetourJoueur.style.display = "none";

  socket.emit('reconnecter_joueur', {
    pseudo,
    code,
    jeton
  });
}


// Afficher les lobbies retrouvés pour ce pseudo.
function afficherChoixReconnexion(pseudo, lobbiesTrouves) {
  const overlay = document.createElement('div');

  overlay.style.cssText = `
    position:fixed;
    inset:0;
    z-index:10000;
    display:flex;
    align-items:center;
    justify-content:center;
    padding:20px;
    box-sizing:border-box;
    background:rgba(0,0,0,0.8);
  `;

  const fenetre = document.createElement('div');

  fenetre.style.cssText = `
    width:100%;
    max-width:420px;
    max-height:80vh;
    overflow-y:auto;
    box-sizing:border-box;
    padding:28px;
    border:2px solid #3855d6;
    border-radius:16px;
    background:#191b1f;
    color:#fff;
    text-align:center;
  `;

  const titre = document.createElement('h2');
  titre.textContent = 'Parties retrouvées';

  const description = document.createElement('p');
  description.textContent =
    `Le pseudo "${pseudo}" est déjà associé à une ou plusieurs parties.`;

  const liste = document.createElement('div');

  liste.style.cssText = `
    display:flex;
    flex-direction:column;
    gap:12px;
    margin:24px 0;
  `;

  // Ajouter un bouton pour chaque lobby retrouvé.
  lobbiesTrouves.forEach(lobby => {
    const bouton = document.createElement('button');

    bouton.textContent = `Rejoindre la partie ${lobby.code}`;
    bouton.style.width = '100%';

    bouton.onclick = () => {
      overlay.remove();
      lancerReconnexion(pseudo, lobby.code);
    };

    liste.appendChild(bouton);
  });

  // Proposer de rejoindre un autre lobby normalement.
  const boutonNouvellePartie = document.createElement('button');

  boutonNouvellePartie.textContent = 'Nouvelle partie';
  boutonNouvellePartie.style.cssText = `
    width:100%;
    margin-top:8px;
    background:#3855d6;
  `;

  boutonNouvellePartie.onclick = () => {
    overlay.remove();
    ouvrirPageJoueur(pseudo);
  };

  const boutonAnnuler = document.createElement('button');

  boutonAnnuler.textContent = 'Annuler';
  boutonAnnuler.style.cssText = `
    width:100%;
    margin-top:12px;
  `;

  boutonAnnuler.onclick = () => {
    overlay.remove();
  };

  fenetre.appendChild(titre);
  fenetre.appendChild(description);
  fenetre.appendChild(liste);
  fenetre.appendChild(boutonNouvellePartie);
  fenetre.appendChild(boutonAnnuler);

  overlay.appendChild(fenetre);
  document.body.appendChild(overlay);
}

// Formater un nombre avec des espaces entre les milliers.
function formaterNombre(valeur) {
  if (valeur === null || valeur === undefined || valeur === '') {
    return valeur;
  }

  const nombre = Number(String(valeur).trim().replace(',', '.'));

  if (!Number.isFinite(nombre)) {
    return valeur;
  }

  return new Intl.NumberFormat('fr-FR', {
    useGrouping: true,
    maximumFractionDigits: 20
  }).format(nombre);
}

// Formater une réponse selon le thème de la question.
function formaterReponse(valeur) {
  if (themeQuestionActuelle.trim().toUpperCase() === 'DATES') {
    return valeur;
  }

  return formaterNombre(valeur);
}

function avatarAvecEtat(avatarNormal, etat) {
  if (!avatarNormal) return avatarNormal;

  return avatarNormal.replace(
    /_(normal|content|decu)(?=\.[^.]+$)/,
    `_${etat}`
  );
}

window.onload = () => {
  homePage.style.display = "flex";
  maitrePage.style.display = "none";
  joueurPage.style.display = "none";
  pseudoInput.value = "";
  codeInput.value = "";
  errorCodeDiv.innerText = "";
  qrCodeDiv.innerHTML = "";
  showQRCode(qrCodeDiv);

  if (!document.getElementById('maitreActions')) {
    const actionsDiv = document.createElement('div');
    actionsDiv.id = 'maitreActions';
    actionsDiv.style.display = 'flex';
    actionsDiv.style.justifyContent = 'center';
    actionsDiv.style.gap = '24px';
    actionsDiv.style.marginTop = '24px';

    btnRetour = document.createElement('button');
    btnRetour.innerText = "Retour";
    btnRetour.style.flex = "1";
    btnRetour.onclick = () => {
      socket.emit('maitre_delete');
      maitrePage.style.display = "none";
      homePage.style.display = "flex";
      codeLabel.innerText = "";
      playersList.innerHTML = "";
      maitreCode = null;
      isQuizzStarted = false;
      socket.emit('joueur_logout');
    };

    btnCreerPartie = document.createElement('button');
    btnCreerPartie.innerText = "Créer partie";
    btnCreerPartie.style.flex = "1";
    btnCreerPartie.disabled = true;
    btnCreerPartie.classList.add('disabled-btn');
    btnCreerPartie.onclick = () => {
      maitrePage.style.display = "none";
      parametresPage.style.display = "flex";
      isQuizzStarted = true;

      // Afficher immédiatement la dernière liste connue.
      const configurationPlayersList =
        document.getElementById('configurationPlayersList');

      if (configurationPlayersList) {
        configurationPlayersList.innerHTML = joueursLobby.map(p =>
          `<li class="player-item">
            <img src="${p.avatar || ''}" class="avatar-maitre" alt="" />
            <span class="player-name" style="color:${p.connecte ? '#fff' : '#ff5c5c'};">
              ${p.pseudo}${p.connecte ? '' : ' (Déconnecté)'}
            </span>
          </li>`
        ).join('');
      }

      socket.emit('quizz_started', { code: maitreCode });
    };

    actionsDiv.appendChild(btnRetour);
    actionsDiv.appendChild(btnCreerPartie);
    maitrePage.appendChild(actionsDiv);

    parametresPage = document.createElement('div');
    parametresPage.className = "center-vertical";
    parametresPage.id = "parametresPage";
    parametresPage.style.display = "none";
    parametresPage.innerHTML = `
      <div style="
        text-align:center;
        font-size:1.2em;
        font-weight:900;
        letter-spacing:3px;
        margin-bottom:18px;
        color:#fff;
      ">
        LOBBY : <span id="lobbyCodeParametres"></span>
      </div>
      <h2 style="text-align:center; margin-bottom:18px;">Paramètres de partie</h2>
      <div style="
        display:grid;
        grid-template-columns:minmax(0, 1fr) 16px minmax(0, 1fr);
        align-items:center;
        column-gap:10px;
        row-gap:14px;
        width:100%;
        max-width:700px;
        margin:0 auto 28px;
      ">
        <label for="nbQuestions" style="
          text-align:right;
          font-size:1.1em;
          font-weight:bold;
        ">
          Nombre de questions
        </label>
        <span style="text-align:center;">:</span>
        <div style="display:flex; align-items:center; gap:8px;">
          <input
            type="number"
            id="nbQuestions"
            min="1"
            max="99"
            value="10"
            style="width:65px; box-sizing:border-box; font-size:1.1em; text-align:center;"
          >
        </div>
        <label for="dureeSaisie" style="
          text-align:right;
          font-weight:bold;
        ">
          Temps de réponse
        </label>
        <span style="text-align:center;">:</span>
        <div style="display:flex; align-items:center; gap:8px;">
          <input
            type="number"
            id="dureeSaisie"
            min="1"
            max="300"
            value="40"
            style="width:65px; box-sizing:border-box; font-size:1.1em; text-align:center;"
          >
          <span>secondes</span>
        </div>

        <label style="text-align:right; font-weight:bold;">
        </label>
        <span style="text-align:center;"></span>
        <label style="display:flex; align-items:center; gap:10px;">
          <input type="checkbox" value="chaudFroid" checked
            style="width:22px;height:22px;">
          <span>Chaud / froid</span>
        </label>

        <label style="text-align:right; font-weight:bold;">
          Jokers disponibles
        </label>
        <span style="text-align:center;">:</span>
        <label style="display:flex; align-items:center; gap:10px;">
          <input type="checkbox" value="podium" checked
            style="width:22px;height:22px;">
          <span>Podium</span>
        </label>

        <label style="text-align:right; font-weight:bold;">
        </label>
        <span style="text-align:center;"></span>
        <label style="display:flex; align-items:center; gap:10px;">
          <input type="checkbox" value="espion" checked
            style="width:22px;height:22px;">
          <span>Espion</span>
        </label>



        <label for="dureeBonus" style="
          text-align:right;
          font-weight:bold;
        ">
          Temps bonus (Podium / Espion)
        </label>
        <span style="text-align:center;">:</span>
        <div style="display:flex; align-items:center; gap:8px;">
          <input
            type="number"
            id="dureeBonus"
            min="1"
            max="300"
            value="15"
            style="width:65px; box-sizing:border-box; font-size:1.1em; text-align:center;"
          >
          <span>secondes</span>
        </div>
      </div>
      <div style="border:2px solid #3855d6; border-radius:12px; padding:18px 16px; max-width:340px; background:#191b1f; margin-bottom:20px;">
        <div style="font-size:1.15em; font-weight:bold; margin-bottom:12px;">
          Joueurs du lobby
        </div>
        <ul id="configurationPlayersList" style="
          list-style:none;
          padding:0;
          margin:0;
        "></ul>
      </div>
      <div style="border:2px solid #3855d6; border-radius:12px; padding:18px 16px; max-width:340px; background:#191b1f;">
        <div style="font-size:1.15em; font-weight:bold; margin-bottom:12px;">Choix des thèmes</div>
        <div id="themesList"></div>
      </div>
      <div id="zoneHistorique" style="border:2px dashed #6478d8; border-radius:12px; padding:16px; max-width:340px; margin-top:20px; text-align:center;">
        <div style="font-size:1.1em; font-weight:bold; margin-bottom:8px;">
          Historique des questions
        </div>
        <p style="margin:8px 0 14px;">
          Facultatif : importe un historique existant.
        </p>
        <input
          type="file"
          id="fichierHistorique"
          accept=".txt,.csv,text/plain,text/csv"
          style="max-width:100%;"
        >
        <p style="margin:10px 0 0; font-size:0.9em;">
          Ou dépose ton fichier dans cette zone.
        </p>
        <div id="statutHistorique" style="margin-top:10px; font-size:0.95em;">
          Aucun historique importé.
        </div>
      </div>
      <div style="display:flex; gap:24px; justify-content:center; margin-top:32px;">
        <button id="btnRetourParam" style="flex:1;">Retour</button>
        <button id="btnDemarrer" style="flex:1;">Démarrer</button>
      </div>

    `;
    document.body.appendChild(parametresPage);

    const themes = [
      "Dates", "Géographie", "Monde vivant", "Economie", "Sciences",
      "Divertissement", "Sondages", "Records", "Improbable"
    ];
    const themesList = parametresPage.querySelector('#themesList');
    themesList.innerHTML = themes.map((nom, idx) => `
      <div style="display:flex; align-items:center; gap:10px; margin-bottom:10px;">
        <input type="checkbox" checked id="themeCheck${idx}" style="width:22px;height:22px;">
        <span style="font-size:1.13em; font-weight:500;">${nom}</span>
      </div>
    `).join('');

    const zoneHistorique = parametresPage.querySelector('#zoneHistorique');
    const fichierHistorique = parametresPage.querySelector('#fichierHistorique');
    const statutHistorique = parametresPage.querySelector('#statutHistorique');

    // Lire et interpréter un fichier d'identifiants séparés par des points-virgules.
    function lireFichierHistorique(fichier) {
      if (!fichier) return;

      const lecteur = new FileReader();

      lecteur.onload = () => {
        const contenu = String(lecteur.result || '');

        historiqueImporte = [
          ...new Set(
            contenu
              .split(';')
              .map(id => id.trim())
              .filter(id => id !== '')
          )
        ];

        statutHistorique.textContent = historiqueImporte.length > 0
          ? `${historiqueImporte.length} identifiant(s) importé(s).`
          : 'Fichier lu, mais aucun identifiant trouvé.';

        statutHistorique.style.color = historiqueImporte.length > 0
          ? '#45d483'
          : '#ffb84d';
      };

      lecteur.onerror = () => {
        historiqueImporte = [];
        statutHistorique.textContent = 'Impossible de lire ce fichier.';
        statutHistorique.style.color = '#ff5c5c';
      };

      lecteur.readAsText(fichier);
    }

    fichierHistorique.addEventListener('change', () => {
      const fichier = fichierHistorique.files[0];
      lireFichierHistorique(fichier);
    });

    // Autoriser le glisser-déposer du fichier.
    zoneHistorique.addEventListener('dragover', evenement => {
      evenement.preventDefault();
      zoneHistorique.style.background = '#292e45';
    });

    zoneHistorique.addEventListener('dragleave', () => {
      zoneHistorique.style.background = '';
    });

    zoneHistorique.addEventListener('drop', evenement => {
      evenement.preventDefault();
      zoneHistorique.style.background = '';

      const fichier = evenement.dataTransfer.files[0];

      if (!fichier) return;

      fichierHistorique.value = '';
      lireFichierHistorique(fichier);
    });
    
    btnDemarrer = parametresPage.querySelector('#btnDemarrer');
    btnDemarrer.onclick = () => {
      const nbQuestions = parseInt(document.getElementById('nbQuestions').value) || 10;
      const dureeSaisie = parseInt(
        document.getElementById('dureeSaisie').value
      ) || 40;
      const dureeBonus = parseInt(
        document.getElementById('dureeBonus').value
      ) || 15;
      const themesCodes = [
        "DATES",
        "GEOGRAPHIE",
        "MONDE VIVANT",
        "ECONOMIE",
        "SCIENCES",
        "DIVERTISSEMENT",
        "SONDAGES",
        "RECORDS",
        "IMPROBABLE"
      ];
      const themesChecked = Array.from(
        document.querySelectorAll('#themesList input[type="checkbox"]:checked')
      ).map(input => {
        const index = Number(input.id.replace('themeCheck', ''));
        return themesCodes[index];
      });
      const jokersAutorises = Array.from(
        parametresPage.querySelectorAll(
          'input[type="checkbox"][value="chaudFroid"]:checked, ' +
          'input[type="checkbox"][value="podium"]:checked, ' +
          'input[type="checkbox"][value="espion"]:checked'
        )
      ).map(input => input.value);
      socket.emit('demarrer_quizz', {
        code: maitreCode,
        nbQuestions,
        themes: themesChecked,
        jokersAutorises,
        historiqueIds: historiqueImporte,
        dureeSaisie,
        dureeBonus
      });
      parametresPage.style.display = "none";
      createPageJeuMaitre();
      pageJeuMaitre.style.display = "flex";
    };
    const btnRetourParam = parametresPage.querySelector('#btnRetourParam');
    btnRetourParam.onclick = () => {
      parametresPage.style.display = "none";
      socket.emit('param_retour', { code: maitreCode });
      maitrePage.style.display = "flex";
      homePage.style.display = "none";
    };
  }

  if (!document.getElementById('btnRetourJoueur')) {
    btnRetourJoueur = document.createElement('button');
    btnRetourJoueur.id = "btnRetourJoueur";
    btnRetourJoueur.innerText = "Retour";
    btnRetourJoueur.style.marginTop = "38px";
    btnRetourJoueur.onclick = () => {
      // Un départ volontaire supprime l'identité de reconnexion.
      supprimerJetonReconnexion(currentLobbyCode, joueurPseudo);
      socket.emit('joueur_logout');
      joueurPage.style.display = "none";
      homePage.style.display = "flex";
      codeInput.value = "";
      errorCodeDiv.innerText = "";
      selectedAvatar = null;
      joueurPseudo = null;
      joueurAvatar = null;
      isQuizzStarted = false;
      avatarsContainer.innerHTML = "";

      // Réinitialiser la position du bouton Retour.
      joueurPage.appendChild(btnRetourJoueur);
      btnRetourJoueur.style.marginTop = "38px";
      btnRetourJoueur.style.marginBottom = "";
    };
    joueurPage.appendChild(btnRetourJoueur);
  }
};

function showQRCode(element) {
  element.innerHTML = "";
  setTimeout(() => {
    new QRCode(element, {
      text: window.location.href,
      width: 140,
      height: 140,
      colorDark: "#222",
      colorLight: "#fff",
      correctLevel: QRCode.CorrectLevel.H
    });
  }, 10);
}

function createPageJeuMaitre() {
  if (!pageJeuMaitre) {
    pageJeuMaitre = document.createElement('div');
    pageJeuMaitre.className = "center-vertical";
    pageJeuMaitre.id = "pageJeuMaitre";
    pageJeuMaitre.style.display = "none";
    document.body.appendChild(pageJeuMaitre);
  }
  pageJeuMaitre.innerHTML = `
    <div style="
      text-align:center;
      font-size:1.2em;
      font-weight:900;
      letter-spacing:3px;
      margin-bottom:18px;
      color:#fff;
    ">
      LOBBY : <span id="lobbyCodeJeu"></span>
    </div>
    <div id="jeuThemeImg" style="text-align:center; margin-bottom:24px;"></div>
    <div id="jeuQuestionLabel" style="font-size:1.5em; font-weight:700; text-align:center; margin-bottom:18px;"></div>
    <div id="jeuCadres" style="display:flex; width:100%; max-width:1000px; box-sizing:border-box; gap:0; align-items:center; justify-content:center; margin:0 auto 24px; padding:0 12px;">
      <div id="jeuReponseCadre" style="display:none; flex:0 0 30%; width:30%; min-width:0; box-sizing:border-box; padding-right:12px;"></div>
      <div id="jeuComplementCadre" style="display:none; flex:1; min-width:0; box-sizing:border-box; padding-left:12px;"></div>
      <div id="jeuTimerCadre" style="width:100px; height:100px; position:relative; display:flex; align-items:center; justify-content:center;"></div>
    </div>
    <table id="jeuJoueursTable" style="width:100%; max-width:700px; margin-bottom:22px;">
      <thead>
        <tr>
          <th id="enteteJoueur" colspan="2"
              style="text-align:center; padding-bottom:18px;
                    border-right:1px solid #454750;">
            Joueur
          </th>
          <th id="enteteReponse"
              style="text-align:center; padding-bottom:18px;
                    border-right:1px solid #454750;">
            Réponse
          </th>
          <th style="text-align:center; padding-bottom:18px;">
            Score question
          </th>
          <th style="text-align:center; padding-bottom:18px;">
            Score total
          </th>
        </tr>
      </thead>
      <tbody id="jeuJoueursTbody"></tbody>
    </table>
    <div style="display:flex; gap:24px; justify-content:center;">
      <button id="btnAfficher" disabled style="flex:1;">Afficher</button>
      <button id="btnAnnulerQuestion" style="flex:1;display:none;">Annuler question</button>
      <button id="btnSuivant" disabled style="flex:1;">Suivant</button>
    </div>
  `;
  const lobbyCodeJeu = document.getElementById('lobbyCodeJeu');

  if (lobbyCodeJeu) {
    lobbyCodeJeu.textContent = maitreCode || '';
  }
}

btnMaitre.onclick = () => {
  socket.emit('maitre_create');
  homePage.style.display = "none";
  maitrePage.style.display = "flex";
  socket.emit('request_theme_images');
};

socket.on('theme_images', (mapping) => {
  themeImages = mapping || {};
});

socket.on('maitre_code', (code) => {
  maitreCode = code;

  if (code) {
    codeLabel.innerText = "CODE : " + code;
  } else {
    codeLabel.innerText = "";
  }

  // Mise à jour du code sur la page des paramètres.
  const lobbyCodeParametres = document.getElementById('lobbyCodeParametres');

  if (lobbyCodeParametres) {
    lobbyCodeParametres.textContent = code || '';
  }

  // Mise à jour du code sur la page de jeu, si elle existe déjà.
  const lobbyCodeJeu = document.getElementById('lobbyCodeJeu');

  if (lobbyCodeJeu) {
    lobbyCodeJeu.textContent = code || '';
  }
});

// Actualiser le statut de connexion dans les tableaux de jeu et de résultats.
function actualiserStatutsConnexion(joueurs) {
  joueurs.forEach(joueur => {
    const ligne = document.querySelector(
      `[data-joueur-id="${joueur.joueurId}"]`
    );

    if (!ligne) return;

    const statut = ligne.querySelector('.connection-status');

    if (!statut) return;

    statut.textContent = joueur.connecte ? '' : ' (Déconnecté)';
    statut.style.color = '#ff5c5c';
  });
}

socket.on('players', (joueurs) => {
  joueursLobby = joueurs;
  // Actualiser les statuts dans les tableaux de jeu et de résultats.
  actualiserStatutsConnexion(joueurs);
  // Affichage de la liste des joueurs dans le lobby d'attente.
  // Les joueurs déconnectés ne doivent pas apparaître dans cette phase.
  const joueursAffiches = isQuizzStarted
    ? joueurs
    : joueurs.filter(j => j.connecte);

  playersList.innerHTML = joueursAffiches.map(p =>
    `<li class="player-item">
      <img src="${p.avatar || ''}" class="avatar-maitre" alt="" />
      <span class="player-name" style="color:${p.connecte ? '#fff' : '#ff5c5c'};">
        ${p.pseudo}${p.connecte ? '' : ' (Déconnecté)'}
      </span>
    </li>`
  ).join('');

  // Actualiser également la liste dédiée dans la configuration.
  const configurationPlayersList =
    document.getElementById('configurationPlayersList');

  if (configurationPlayersList) {
    configurationPlayersList.innerHTML = joueurs.map(p =>
      `<li class="player-item">
        <img src="${p.avatar || ''}" class="avatar-maitre" alt="" />
        <span class="player-name" style="color:${p.connecte ? '#fff' : '#ff5c5c'};">
          ${p.pseudo}${p.connecte ? '' : ' (Déconnecté)'}
        </span>
      </li>`
    ).join('');
  }

  // Le bouton de création dépend du nombre de joueurs connectés.
  if (btnCreerPartie) {
    const nbJoueursConnectes = joueurs.filter(j => j.connecte).length;
    btnCreerPartie.disabled = nbJoueursConnectes < 2;
    btnCreerPartie.classList.toggle(
      'disabled-btn',
      btnCreerPartie.disabled
    );
  }
});

btnJoueur.onclick = () => {
  const pseudo = pseudoInput.value.trim();

  if (pseudo.length === 0) {
    alert("Entrez un pseudo avant de jouer !");
    return;
  }

  // Éviter de lancer plusieurs recherches simultanément.
  if (pseudoRechercheEnCours !== null) {
    return;
  }

  pseudoRechercheEnCours = pseudo;
  btnJoueur.disabled = true;

  // Rechercher les parties déjà associées à ce pseudo.
  socket.emit('rechercher_lobbies_joueur', { pseudo });
};

socket.on('resultat_recherche_lobbies', (lobbiesTrouves) => {
  if (pseudoRechercheEnCours === null) {
    return;
  }

  const pseudo = pseudoRechercheEnCours;

  pseudoRechercheEnCours = null;
  btnJoueur.disabled = false;

  if (lobbiesTrouves && lobbiesTrouves.length > 0) {
    // Une ou plusieurs parties existent déjà pour ce pseudo.
    afficherChoixReconnexion(pseudo, lobbiesTrouves);
  } else {
    // Aucun résultat : conserver le parcours habituel.
    ouvrirPageJoueur(pseudo);
  }
});

codeInput.addEventListener('input', () => {
  const code = codeInput.value.trim().toUpperCase();

  codeInput.value = code;
  avatarsContainer.innerHTML = '';
  selectedAvatar = null;

  if (code.length !== 6) {
    errorCodeDiv.innerText = '';
    labelInput.style.display = "none";
    return;
  }

  errorCodeDiv.innerText = 'Vérification du code...';

  socket.emit('verifier_code_lobby', { code });
});

socket.on('code_lobby_valide', ({ code }) => {
  // Ignorer une réponse qui concerne un ancien code saisi.
  if (codeInput.value.trim().toUpperCase() !== code) return;

  // Le code est valide : masquer le champ et le message d'erreur.
  codeInput.style.display = "none";
  errorCodeDiv.innerText = '';
  errorCodeDiv.style.display = "none";

  // Afficher le texte de sélection des avatars.
  labelInput.style.display = "";

  // Déplacer le bouton Retour tout en haut de la page.
  joueurPage.insertBefore(btnRetourJoueur, joueurPage.firstChild);
  btnRetourJoueur.style.display = "inline-block";
  btnRetourJoueur.style.marginTop = "0";
  btnRetourJoueur.style.marginBottom = "24px";

  // Demander la liste des avatars disponibles.
  socket.emit('requestNormalAvatars');
});

socket.on('code_lobby_refuse', ({ code, message }) => {
  // Ignorer une réponse qui concerne un ancien code saisi.
  if (codeInput.value.trim().toUpperCase() !== code) return;

  avatarsContainer.innerHTML = '';
  labelInput.style.display = "none";
  errorCodeDiv.innerText = message;
});

socket.on('normalAvatars', (avatarFiles) => {
  if (!isQuizzStarted) {
    avatarsContainer.innerHTML = avatarFiles.map(file =>
      `<img src="${file}" class="avatar-item" style="margin:12px;" />`
    ).join('');
    document.querySelectorAll('.avatar-item').forEach(img => {
      img.onclick = () => {
        selectedAvatar = img.src;
        document.querySelectorAll('.avatar-item').forEach(i => i.classList.remove('selected'));
        img.classList.add('selected');
        const pseudo = pseudoInput.value.trim();
        const code = codeInput.value.trim().toUpperCase();
        if (pseudo.length === 0) {
          errorCodeDiv.innerText = "Entrez un pseudo avant de jouer !";
          return;
        }
        if (code.length !== 6) {
          errorCodeDiv.innerText = "Entrez un code de 6 lettres.";
          return;
        }
        joueurPseudo = pseudo;
        joueurAvatar = selectedAvatar;
        currentLobbyCode = code;

        // Récupérer le jeton précédemment enregistré dans ce navigateur.
        const cleJeton = cleJetonReconnexion(code, pseudo);
        const jeton = localStorage.getItem(cleJeton);

        // Envoyer le jeton au serveur (ou null pour une première connexion).
        socket.emit('joueur_join', {
          pseudo,
          code,
          avatar: selectedAvatar,
          jeton
        });

        errorCodeDiv.innerText = "";
      };
    });
    codeInput.style.display = "none";
    errorCodeDiv.style.display = "none";
    labelInput.style.display = "";

    // Conserver le bouton Retour en première position.
    joueurPage.insertBefore(btnRetourJoueur, joueurPage.firstChild);
    btnRetourJoueur.style.display = "inline-block";
    btnRetourJoueur.style.marginTop = "0";
    btnRetourJoueur.style.marginBottom = "24px";
  } else {
    avatarsContainer.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:center;
            gap:28px; width:max-content; max-width:100%;
            box-sizing:border-box; margin:24px auto 0;">
        <img src="${joueurAvatar || ''}" class="avatar-maitre" alt="" />
        <span class="player-name">${joueurPseudo || ''}</span>
      </div>
    `;
    codeInput.style.display = "none";
    errorCodeDiv.style.display = "none";
    labelInput.style.display = "none";
    btnRetourJoueur.style.display = "none";
  }
});

// Enregistrer le jeton privé transmis par le serveur.
socket.on('joueur_join_ok', ({ code, pseudo, avatar, jeton }) => {
  currentLobbyCode = code;
  joueurPseudo = pseudo;
  joueurAvatar = avatar;

  const cleJeton = cleJetonReconnexion(code, pseudo);
  localStorage.setItem(cleJeton, jeton);
});

socket.on('reconnexion_refusee', (message) => {
  joueurPage.style.display = "none";
  homePage.style.display = "flex";

  avatarsContainer.innerHTML = "";
  joueurPseudo = null;
  joueurAvatar = null;
  currentLobbyCode = null;
  selectedAvatar = null;
  isQuizzStarted = false;

  alert(message);
});

socket.on('errorCode', (msg) => {
  errorCodeDiv.innerText = msg;
  errorCodeDiv.style.display = "";

  // Réafficher le champ pour permettre une nouvelle saisie.
  codeInput.style.display = "";

  // Masquer le texte de sélection et supprimer les avatars.
  labelInput.style.display = "none";
  avatarsContainer.innerHTML = "";
  selectedAvatar = null;

  // Conserver le bouton Retour accessible.
  btnRetourJoueur.style.display = "inline-block";
});

socket.on('quizz_started', () => {
  isQuizzStarted = true;
  avatarsContainer.innerHTML = `
    <div style="display:flex; align-items:center; justify-content:center;
            gap:28px; width:max-content; max-width:100%;
            box-sizing:border-box; margin:24px auto 0;">
      <img src="${joueurAvatar || ''}" class="avatar-maitre" alt="" />
      <span class="player-name">${joueurPseudo || ''}</span>
    </div>
  `;
  codeInput.style.display = "none";
  errorCodeDiv.style.display = "none";
  labelInput.style.display = "none";
  btnRetourJoueur.style.display = "none";
});

socket.on('disconnect', () => {
  joueurPage.style.display = "none";
  homePage.style.display = "flex";
  avatarsContainer.innerHTML = "";
  selectedAvatar = null;
  joueurPseudo = null;
  joueurAvatar = null;
  isQuizzStarted = false;
  codeInput.value = "";
  errorCodeDiv.innerText = "";
});

socket.on('param_retour_joueurs', () => {
  isQuizzStarted = false;
  joueurPage.style.display = "flex";
  homePage.style.display = "none";
  avatarsContainer.innerHTML = "";
  btnRetourJoueur.style.display = "inline-block";
  codeInput.style.display = "";
  errorCodeDiv.style.display = "";
  labelInput.style.display = "";
  socket.emit('requestNormalAvatars');
});

socket.on('nouvelle_partie_attente_joueur', () => {
  // Le joueur reste connecté au lobby et conserve son identité.
  isQuizzStarted = false;

  // Réinitialiser l'avatar après la fin de la partie précédente.
  joueurAvatar = avatarAvecEtat(joueurAvatar, 'normal');

  joueurPage.style.display = 'flex';
  homePage.style.display = 'none';

  // Afficher uniquement l'avatar et le pseudo.
  avatarsContainer.innerHTML = `
    <div style="
      display:flex;
      align-items:center;
      justify-content:center;
      gap:28px;
      width:max-content;
      max-width:100%;
      box-sizing:border-box;
      margin:24px auto 0;
    ">
      <img src="${joueurAvatar || ''}" class="avatar-maitre" alt="" />
      <span class="player-name">${joueurPseudo || ''}</span>
    </div>
  `;

  // Masquer les contrôles de connexion et de sélection.
  codeInput.style.display = 'none';
  errorCodeDiv.style.display = 'none';
  labelInput.style.display = 'none';
  btnRetourJoueur.style.display = 'none';
});

socket.on('param_retour_maitre', () => {
  parametresPage.style.display = "none";
  maitrePage.style.display = "flex";
  homePage.style.display = "none";
});
socket.on('erreur_demarrage_quizz', (message) => {
  if (pageJeuMaitre) {
    pageJeuMaitre.style.display = 'none';
  }
  if (parametresPage) {
    parametresPage.style.display = 'flex';
  }
  alert(message);
});

// ----------- TABLEAU + CADRES MODIFIÉS ET GESTION ENVOI DE REPONSE JOUEUR ----------
socket.on('afficher_question', ({ question, index, total, joueurs, themeImages }) => {

  // Déterminer si la question affichée est la dernière.
  derniereQuestionAffichee = index === total - 1;

  const enteteJoueur = document.getElementById('enteteJoueur');

  if (enteteJoueur) {
    enteteJoueur.style.display = '';
    enteteJoueur.colSpan = 2;
    enteteJoueur.textContent = 'Joueur';
  }

  document.querySelectorAll('#jeuJoueursTbody .col-statut')
    .forEach(cellule => {
      cellule.style.display = '';
    });

  pageJeuMaitre.style.display = "flex";
  roundAnswer = question.reponse;
  roundComplement = question.complement;
  themeQuestionActuelle = question.theme || '';

  // Cadre de réponse et complément sont cachés par défaut
  document.getElementById('jeuReponseCadre').style.display = "none";
  document.getElementById('jeuComplementCadre').style.display = "none";

  // Le contenu est prêt, mais invisible
  document.getElementById('jeuReponseCadre').innerHTML = `<div style="background:#2b2c32;border-radius:16px;padding:18px 38px;font-size:2.2em;font-weight:bold;min-width:120px;text-align:center;box-shadow:0 2px 13px #0005;border:4px solid #3855d6;color:#fff;">${formaterReponse(roundAnswer)}</div>`;
  document.getElementById('jeuComplementCadre').innerHTML = `<div style="font-size:1.18em;font-weight:500;text-align:center;color:#ececec; margin-top:20px;">${roundComplement}</div>`;

  document.getElementById('jeuThemeImg').innerHTML = "";
  if (themeImages && question.theme && themeImages[question.theme.toUpperCase()]) {
    document.getElementById('jeuThemeImg').innerHTML = `<img src="${themeImages[question.theme.toUpperCase()]}" style="width:350px; height:140px; object-fit:cover; border-radius:18px;">`;
  }
  document.getElementById('jeuQuestionLabel').innerText = `Question ${index+1}/${total} : ${question.question}`;

  // Génération du tableau joueurs
  const tbody = document.getElementById('jeuJoueursTbody');
  tbody.innerHTML = joueurs.map((j, idx) =>
    `<tr data-joueur-id="${j.joueurId || ''}">    
      <td class="col-statut"
          style="text-align:center; font-size:2em; font-weight:900;
                line-height:1; padding:10px 8px;
                color:#ff5c5c; border-top:1px solid #353740;">
        ✕
      </td>
      <td class="col-joueur"
          style="text-align:left; padding:10px 12px 10px 8px;
                border-top:1px solid #353740;
                border-right:1px solid #454750;">
        <div style="display:flex;align-items:center;gap:12px;">
          <img src="${j.avatar}" class="avatar-maitre" style="width:54px;height:54px;margin:0;">
          <span class="player-name">${j.pseudo}</span>
          <span class="connection-status" style="color:#ff5c5c;">
            ${j.connecte ? '' : ' (Déconnecté)'}
          </span>
        </div>
      </td>
      <td class="col-reponse"
          style="text-align:center; padding:10px 8px;
                border-top:1px solid #353740;
                border-right:1px solid #454750;">
        <span id="reponse${idx}">-</span>
      </td>
      <td class="col-score-manche"
          style="text-align:center; padding:10px 8px;
                border-top:1px solid #353740;">
        0
      </td>
      <td class="col-score-total"
          style="text-align:center; padding:10px 8px;
                border-top:1px solid #353740;">
        ${j.scoreTotal ?? 0}
      </td>
    </tr>`
  ).join('');

  const btnAfficher = document.getElementById('btnAfficher');
  const btnAnnuler = document.getElementById('btnAnnulerQuestion');
  const btnSuivant = document.getElementById('btnSuivant');

  btnAfficher.textContent = 'Réponse';
  btnAfficher.style.display = 'none';
  btnAfficher.disabled = true;

  btnAnnuler.style.display = 'none';
  btnAnnuler.disabled = true;

  btnSuivant.textContent = derniereQuestionAffichee
    ? 'Résultats de partie'
    : 'Suivant';
  btnSuivant.style.display = 'none';
  btnSuivant.disabled = true;

  // Demander aux joueurs de ce lobby d'afficher le champ de saisie
  currentLobbyCode = maitreCode;
  socket.emit('demande_saisie_joueur', { code: maitreCode, joueurs: joueurs.map(j => j.pseudo) });
});

socket.on('debut_saisie', ({ duree }) => {
  const btnAfficher = document.getElementById('btnAfficher');
  const btnAnnuler = document.getElementById('btnAnnulerQuestion');
  const btnSuivant = document.getElementById('btnSuivant');

  btnAfficher.style.display = 'none';
  btnAnnuler.style.display = 'none';
  btnSuivant.style.display = 'none';

  btnAfficher.disabled = true;
  btnAnnuler.disabled = true;
  btnSuivant.disabled = true;

  displayTimer(duree, () => {
    // Le serveur gère la clôture effective.
    // Ce callback ne doit plus révéler les réponses.
  });
});


// --- Début de la phase bonus Podium / Espion ---
socket.on('debut_resaisie_bonus', ({
  duree,
  debutResaisie,
  autorise,
  joker,
  rang
}) => {

  // Cas du maître : démarrer le chronomètre.
  if (autorise === undefined) {
    displayTimer(duree, () => {
      // Le serveur gère la clôture effective.
    }, true);
    return;
  }

  // Cas d'un joueur sans joker donnant accès au bonus.
  if (!autorise) {
    if (timerInterval !== null) {
      clearInterval(timerInterval);
      timerInterval = null;
    }

    avatarsContainer.innerHTML = `
      <div style="
        display:flex;
        align-items:center;
        justify-content:center;
        gap:28px;
        width:max-content;
        max-width:100%;
        box-sizing:border-box;
        margin:24px auto 0;
      ">
        <img src="${joueurAvatar || ''}" class="avatar-maitre" alt="" />
        <span class="player-name">${joueurPseudo || ''}</span>
      </div>
    `;

    joueurResponseSent = "";
    return;
  }

  // Cas d'un joueur Podium ou Espion.
  const zoneJokers = document.getElementById('zoneJokers');
  const popupEspion = document.getElementById('popupEspion');
  const infoJoker = document.getElementById('infoJoker');
  const champReponse = document.getElementById('champReponseJoueur');

  if (zoneJokers) zoneJokers.remove();
  if (popupEspion) popupEspion.remove();

  // Le joueur Podium conserve son classement initial.
  if (joker === 'podium' && infoJoker) {
    const rangTexte = rang === 1 ? '1er' : `${rang}ème`;
    infoJoker.textContent = `Vous étiez ${rangTexte}`;
    infoJoker.style.display = 'flex';
  }

  // Le joueur Espion conserve l'affichage de sa réponse espionnée.
  // Aucun rang ne lui est communiqué.

  if (champReponse) {
    champReponse.value = '';
    champReponse.focus();
  }

  joueurResponseSent = "";

  // Démarrer le chronomètre bonus sur le téléphone.
  displayTimerJoueur(debutResaisie, duree);
});

// --- Style graphique provisoire des jokers ---
const styleJokers = document.createElement('style');

styleJokers.textContent = `
  .btn-joker {
    width:64px;
    height:64px;
    flex:0 0 64px;
    border-radius:50%;
    border:3px solid rgba(255,255,255,0.8);
    color:white;
    font-size:1.35em;
    font-weight:900;
    cursor:pointer;
    display:flex;
    align-items:center;
    justify-content:center;
    box-shadow:0 3px 10px rgba(0,0,0,0.35);
    touch-action:manipulation;
  }

  .btn-joker:disabled {
    background:#777 !important;
    color:#bbb;
    border-color:#999;
    box-shadow:none;
    cursor:not-allowed;
    opacity:0.65;
  }
`;

document.head.appendChild(styleJokers);

// --- Partie joueur : affichage du champ de saisie pendant le timer ---
socket.on('afficher_saisie_joueur', ({
  code,
  duree,
  debutSaisie,
  theme,
  jokersAutorises = ['chaudFroid', 'podium', 'espion'],
  jokersUtilises = []
}) => {
  themeQuestionActuelle = theme || '';
  if (currentLobbyCode === code && joueurAvatar && joueurPseudo) {
    avatarsContainer.innerHTML = `
      <div style="
        display:flex;
        flex-direction:column;
        align-items:stretch;
        width:max-content;
        max-width:100%;
        box-sizing:border-box;
        margin:24px auto 0;
        gap:24px;
      ">
        <div style="
          display:flex;
          align-items:center;
          justify-content:center;
          gap:28px;
          width:max-content;
          max-width:100%;
          box-sizing:border-box;
        ">
          <img src="${joueurAvatar}" class="avatar-maitre" alt="" />
          <span class="player-name">${joueurPseudo}</span>
        </div>

        <div id="timerJoueur" style="
          text-align:center;
          font-size:2.5em;
          font-weight:900;
          color:#fff;
          margin-top:4px;
        ">${duree}</div>

        <!-- Zone des jokers -->
        <div id="zoneJokers" style="
          width:100%;
          display:flex;
          justify-content:center;
          align-items:center;
          gap:16px;
        ">
          <button class="btn-joker" data-joker="chaudFroid"
            title="Chaud / froid"
            style="background:#e49a29;">
            🌡️
          </button>

          <button class="btn-joker" data-joker="podium"
            title="Podium"
            style="background:#3855d6;">
            🏆
          </button>

          <button class="btn-joker" data-joker="espion"
            title="Espion"
            style="background:#399c85;">
            🕵
          </button>
        </div>

        <!-- Label affiché après sélection -->
        <div id="infoJoker" style="
          display:none;
          width:100%;
          min-height:54px;
          box-sizing:border-box;
          align-items:center;
          justify-content:center;
          text-align:center;
          font-size:1.1em;
          font-weight:700;
          color:#fff;
        "></div>

        <!-- Fenêtre de sélection de la cible -->
        <div id="popupEspion" style="
          display:none;
          position:fixed;
          inset:0;
          z-index:1000;
          background:rgba(0,0,0,0.75);
          align-items:center;
          justify-content:center;
          padding:20px;
          box-sizing:border-box;
        ">
          <div style="
            width:100%;
            max-width:340px;
            max-height:75vh;
            overflow-y:auto;
            background:#292b34;
            border:2px solid #399c85;
            border-radius:16px;
            padding:18px;
            box-sizing:border-box;
          ">
            <div style="
              color:white;
              text-align:center;
              font-size:1.2em;
              font-weight:bold;
              margin-bottom:16px;
            ">Choisissez un joueur</div>

            <div id="listeCiblesEspion" style="
              display:flex;
              flex-direction:column;
              gap:10px;
            "></div>

            <button id="fermerPopupEspion" style="
              display:block;
              margin:16px auto 0;
              padding:10px 18px;
              background:#555965;
              color:white;
              border:none;
              border-radius:8px;
              cursor:pointer;
            ">Annuler</button>
          </div>
        </div>

        <div id="reponseForm" style="
          width:100%;
          box-sizing:border-box;
          margin:0;
          display:flex;
          flex-direction:column;
          align-items:stretch;
          gap:8px;
        ">
          <input
            id="champReponseJoueur"
            type="text"
            style="
              width:100%;
              box-sizing:border-box;
              padding:10px 14px;
              font-size:1.25em;
              text-align:center;
              border-radius:8px;
              border:2px solid #3855d6;
            "
            placeholder="Votre réponse"
            autocomplete="off"
          >

          <button
            id="btnEnvoyerReponse"
            style="
              width:100%;
              box-sizing:border-box;
              margin:0;
              padding:8px 18px;
              font-size:1.1em;
              border-radius:8px;
              background:#3855d6;
              color:#fff;
              border:none;
              cursor:pointer;
            "
          >ENVOYER</button>
        </div>
      </div>
    `;
    displayTimerJoueur(debutSaisie, duree);

    // Ne conserver que les jokers autorisés par le maître.
    const zoneJokers = document.getElementById('zoneJokers');

    zoneJokers.querySelectorAll('.btn-joker').forEach(bouton => {
      if (!jokersAutorises.includes(bouton.dataset.joker)) {
        bouton.remove();
      }
    });

    // Masquer complètement la ligne si aucun joker n'est autorisé.
    if (zoneJokers.querySelectorAll('.btn-joker').length === 0) {
      zoneJokers.style.display = 'none';
    }

    // Griser les jokers déjà consommés pendant cette partie.
    zoneJokers.querySelectorAll('.btn-joker').forEach(bouton => {
      bouton.disabled = jokersUtilises.includes(bouton.dataset.joker);
    });

    const champReponse = document.getElementById('champReponseJoueur');

    // Formater la saisie au fil de la frappe, sans déplacer brutalement le curseur.
    champReponse.addEventListener('input', () => {
      const valeurInitiale = champReponse.value;
      const positionCurseur = champReponse.selectionStart ?? valeurInitiale.length;

      // Compter les caractères utiles avant le curseur, hors espaces de groupement.
      const texteAvantCurseur = valeurInitiale
        .slice(0, positionCurseur)
        .replace(/[\s\u00A0\u202F]/g, '');

      const caracteresAvantCurseur =
        (texteAvantCurseur.match(/[0-9+\-.,]/g) || []).length;

      const valeurBrute = valeurInitiale.replace(/[\s\u00A0\u202F]/g, '');
      const valeurNormalisee = valeurBrute.replace(',', '.');

      // Tolérer les saisies momentanément incomplètes (ex. "-" ou "1250,").
      if (!/^[-+]?\d*\.?\d*$/.test(valeurNormalisee) || !/\d/.test(valeurNormalisee)) {
        return;
      }

      const separateurFinal = /[.,]$/.test(valeurBrute);
      let valeurFormatee = formaterReponse(valeurNormalisee);

      // Conserver la virgule si le joueur est en train de saisir les décimales.
      if (separateurFinal) {
        valeurFormatee += ',';
      }

      if (valeurFormatee === valeurInitiale) return;

      champReponse.value = valeurFormatee;

      // Replacer le curseur après le même nombre de caractères utiles.
      let nouvellePosition = 0;
      let caracteresComptes = 0;

      while (
        nouvellePosition < valeurFormatee.length &&
        caracteresComptes < caracteresAvantCurseur
      ) {
        if (/[0-9+\-.,]/.test(valeurFormatee[nouvellePosition])) {
          caracteresComptes++;
        }
        nouvellePosition++;
      }

      champReponse.setSelectionRange(nouvellePosition, nouvellePosition);
    });

    document.getElementById('btnEnvoyerReponse').onclick = function() {
      // Retirer les espaces de groupement avant validation et envoi au serveur.
      let val = champReponse.value
        .trim()
        .replace(/[\s\u00A0\u202F]/g, '')
        .replace(',', '.');


      if (!/^[-+]?\d*\.?\d+$/.test(val)) {
        alert("Réponse numérique attendue.");
        return;
      }

      joueurResponseSent = val;
      socket.emit('envoi_reponse_joueur', {
        code: code,
        pseudo: joueurPseudo,
        reponse: val
      });

      champReponse.value = '';
      champReponse.focus();
    };

    // --- Sélection des jokers ---
    zoneJokers.querySelectorAll('.btn-joker').forEach(bouton => {
      bouton.onclick = () => {
        const joker = bouton.dataset.joker;

        // Pour Espion, demander d'abord la liste des cibles.
        if (joker === 'espion') {
          socket.emit('demander_cibles_espion', { code });
          return;
        }

        // Pour les autres jokers, conserver le fonctionnement actuel.
        socket.emit('selectionner_joker', {
          code,
          joker
        });
      };
    });

    // --- Annulation de la sélection d'une cible Espion ---
    document.getElementById('fermerPopupEspion').onclick = () => {
      document.getElementById('popupEspion').style.display = 'none';
    };
  }
});

// --- Affichage de la liste des cibles possibles pour Espion ---
socket.on('liste_cibles_espion', (cibles) => {
  const popupEspion = document.getElementById('popupEspion');
  const listeCibles = document.getElementById('listeCiblesEspion');

  if (!popupEspion || !listeCibles) return;

  listeCibles.innerHTML = '';

  // Prévoir le cas où aucune cible n'est disponible.
  if (!Array.isArray(cibles) || cibles.length === 0) {
    listeCibles.textContent = 'Aucun autre joueur disponible.';
  } else {
    cibles.forEach(cible => {
      const bouton = document.createElement('button');

      bouton.type = 'button';
      bouton.style.display = 'flex';
      bouton.style.alignItems = 'center';
      bouton.style.gap = '12px';
      bouton.style.width = '100%';
      bouton.style.padding = '10px';
      bouton.style.background = '#383c48';
      bouton.style.color = '#fff';
      bouton.style.border = '1px solid #555965';
      bouton.style.borderRadius = '8px';
      bouton.style.cursor = 'pointer';

      const avatar = document.createElement('img');
      avatar.src = cible.avatar || '';
      avatar.alt = '';
      avatar.style.width = '42px';
      avatar.style.height = '42px';
      avatar.style.objectFit = 'cover';
      avatar.style.borderRadius = '50%';

      const pseudo = document.createElement('span');
      pseudo.textContent = cible.pseudo;

      bouton.appendChild(avatar);
      bouton.appendChild(pseudo);

      // Confirmer la cible choisie auprès du serveur.
      bouton.onclick = () => {
        socket.emit('selectionner_joker', {
          code: codeInput.value.trim().toUpperCase(),
          joker: 'espion',
          cibleSocketId: cible.socketId
        });
      };

      listeCibles.appendChild(bouton);
    });
  }

  popupEspion.style.display = 'flex';
});

// --- Confirmation de la sélection d'un joker par le serveur ---
socket.on('joker_selectionne', ({ joker }) => {
  const zoneJokers = document.getElementById('zoneJokers');
  const infoJoker = document.getElementById('infoJoker');
  const popupEspion = document.getElementById('popupEspion');

  // Ne rien faire si la saisie n'est plus affichée.
  if (!zoneJokers || !infoJoker) return;

  // Masquer les trois boutons après validation.
  zoneJokers.style.display = 'none';

  // Masquer également une éventuelle fenêtre de sélection.
  if (popupEspion) {
    popupEspion.style.display = 'none';
  }

  const messages = {
    chaudFroid: 'Attente saisie...',
    podium: 'Attente des réponses...',
    espion: 'Espionnage en cours...'
  };

  infoJoker.textContent = messages[joker] || '';
  infoJoker.style.display = 'flex';

  // Le joker Chaud / froid annule la saisie précédente.
  if (joker === 'chaudFroid') {
    const champReponse = document.getElementById('champReponseJoueur');

    if (champReponse) {
      champReponse.value = '';
      champReponse.focus();
    }

    joueurResponseSent = '';
  }
});

// --- Mise à jour de la réponse espionnée ---
socket.on('mise_a_jour_espion', ({ reponse }) => {
  const infoJoker = document.getElementById('infoJoker');

  if (!infoJoker) return;

  infoJoker.textContent = `Réponse espionnée : ${formaterReponse(reponse)}`;
});

// --- Indice du joker Chaud / froid ---
socket.on('indice_chaud_froid', ({ indice }) => {
  const infoJoker = document.getElementById('infoJoker');
  if (!infoJoker) return;

  const messages = {
    plus: 'C’est plus !',
    moins: 'C’est moins !',
    parfait: 'C’est parfait !'
  };

  infoJoker.textContent = messages[indice] || '';
});

// --- Confirmation de la troisième saisie du joker Chaud / froid ---
socket.on('chaud_froid_reponse_finale', () => {
  const infoJoker = document.getElementById('infoJoker');
  if (!infoJoker) return;

  infoJoker.textContent = 'Saisie prise en compte';
});

socket.on('changer_etat_avatar_joueur', ({ etat }) => {
  if (!joueurAvatar) return;

  joueurAvatar = avatarAvecEtat(joueurAvatar, etat);

  const avatarAffiche =
    avatarsContainer.querySelector('img:not(.avatar-item)');

  if (avatarAffiche) {
    avatarAffiche.src = joueurAvatar;
  }
});

// --- Retour à l'affichage initial à la fin du timer sur la page joueur ---
socket.on('reset_affichage_joueur', () => {
  if (joueurAvatar && joueurPseudo) {
    avatarsContainer.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:center;
            gap:28px; width:max-content; max-width:100%;
            box-sizing:border-box; margin:24px auto 0;">
        <img src="${joueurAvatar}" class="avatar-maitre" alt="" />
        <span class="player-name">${joueurPseudo}</span>
      </div>
    `;
    joueurResponseSent = "";
  }
});

socket.on('fin_saisie_joueur', () => {
  if (timerInterval !== null) {
    clearInterval(timerInterval);
    timerInterval = null;
  }

  const timerJoueur = document.getElementById('timerJoueur');

  if (timerJoueur) {
    timerJoueur.remove();
  }

  const formulaire = document.getElementById('reponseForm');

  if (formulaire) {
    formulaire.remove();
  }

  // Masquer les éléments graphiques des jokers.
  const zoneJokers = document.getElementById('zoneJokers');
  const infoJoker = document.getElementById('infoJoker');
  const popupEspion = document.getElementById('popupEspion');

  if (zoneJokers) {
    zoneJokers.remove();
  }

  if (infoJoker) {
    infoJoker.remove();
  }

  if (popupEspion) {
    popupEspion.remove();
  }

  joueurResponseSent = "";
});

// --- Réception de la réponse côté maître : mise à jour du tableau ---
socket.on('statut_reponse', ({ pseudo, valide }) => {
  const lignes = Array.from(
    document.querySelectorAll('#jeuJoueursTbody tr')
  );

  const ligne = lignes.find(tr =>
    tr.querySelector('.player-name')?.textContent === pseudo
  );

  if (!ligne) return;

  const statut = ligne.querySelector('.col-statut');
  if (!statut) return;


  statut.textContent = valide ? '✓' : '✕';
  statut.setAttribute(
    'aria-label',
    valide ? 'Réponse valide' : 'Réponse invalide'
  );

  statut.style.color = valide ? '#45d483' : '#ff5c5c';
  statut.style.fontSize = '2em';
  statut.style.fontWeight = '900';
  statut.style.lineHeight = '1';
  statut.style.textAlign = 'center';
  statut.style.padding = '4px 8px';

});

socket.on('fin_saisie', ({ reponses }) => {

  if (timerInterval !== null) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  document.getElementById('jeuTimerCadre').style.display = 'none';

  const btnAfficher = document.getElementById('btnAfficher');
  const btnAnnuler = document.getElementById('btnAnnulerQuestion');
  const btnSuivant = document.getElementById('btnSuivant');

  // Les valeurs deviennent visibles, mais pas la réponse de référence.
  reponses.forEach(item => {

    // Identifier le joueur grâce à son identifiant unique.
    const ligne = Array.from(
      document.querySelectorAll('#jeuJoueursTbody tr')
    ).find(tr => tr.dataset.joueurId === item.joueurId);

    if (!ligne) return;

    const reponseCell = ligne.querySelector('.col-reponse');

    if (reponseCell) {
      // Créer un label visuellement discret, mais modifiable au double-clic.
      const label = document.createElement('span');

      label.className = 'reponse-editable';
      label.dataset.reponse = item.reponse ?? '';
      label.textContent = item.reponse === null
        ? '—'
        : formaterReponse(item.reponse);

      label.title = 'Double-cliquez pour modifier cette réponse';
      label.style.cursor = 'text';
      label.style.textDecoration = 'underline dotted';
      label.style.textUnderlineOffset = '4px';

      reponseCell.replaceChildren(label);
    }

    const statut = ligne.querySelector('.col-statut');

    if (statut) {
      const iconesJokers = {
        chaudFroid: '🌡️',
        podium: '🏆',
        espion: '🕵️'
      };

      statut.textContent = iconesJokers[item.joker] || '';

      statut.style.fontSize = '1.6em';
      statut.style.fontWeight = '900';
      statut.style.lineHeight = '1';
      statut.style.textAlign = 'center';
      statut.style.padding = '4px 8px';
      statut.style.color = '#fff';

      statut.setAttribute(
        'aria-label',
        item.joker ? `Joker utilisé : ${item.joker}` : 'Aucun joker utilisé'
      );
    }
  });

  btnAfficher.textContent = 'Réponse';
  btnAfficher.style.display = '';
  btnAfficher.disabled = false;

  btnAnnuler.style.display = 'none';
  btnAnnuler.disabled = true;

  btnSuivant.style.display = 'none';
  btnSuivant.disabled = true;
});

// --- Modification des réponses par double-clic (maître uniquement) ---
document.addEventListener('dblclick', evenement => {
  const label = evenement.target.closest('.reponse-editable');

  if (!label) return;

  const ligne = label.closest('tr[data-joueur-id]');
  if (!ligne) return;

  const joueurId = ligne.dataset.joueurId;
  const ancienneValeur = label.dataset.reponse ?? '';

  // Créer le champ de saisie.
  const input = document.createElement('input');

  input.type = 'text';
  input.inputMode = 'decimal';
  input.autocomplete = 'off';
  input.className = 'reponse-edit-input';
  input.value = ancienneValeur;

  input.style.cssText = `
    width:100%;
    max-width:150px;
    box-sizing:border-box;
    padding:5px;
    text-align:center;
    font:inherit;
    color:#fff;
    background:#202127;
    border:1px solid #d4af37;
    border-radius:6px;
  `;

  label.replaceWith(input);

  input.focus();
  input.select();

  // Reconstituer le label initial, notamment en cas d'annulation.
  function restaurerLabel() {
    const nouveauLabel = document.createElement('span');

    nouveauLabel.className = 'reponse-editable';
    nouveauLabel.dataset.reponse = ancienneValeur;
    nouveauLabel.textContent = ancienneValeur === ''
      ? '—'
      : formaterReponse(ancienneValeur);

    nouveauLabel.title = 'Double-cliquez pour modifier cette réponse';
    nouveauLabel.style.cursor = 'text';
    nouveauLabel.style.textDecoration = 'underline dotted';
    nouveauLabel.style.textUnderlineOffset = '4px';

    input.replaceWith(nouveauLabel);
  }

  let modificationTerminee = false;

  // Enregistrer la nouvelle valeur lorsque le champ perd le focus.
  function enregistrerReponse() {
    if (modificationTerminee) return;

    const valeur = input.value.trim().replace(',', '.');

    // Refuser une saisie vide ou non numérique.
    if (valeur === '' || !Number.isFinite(Number(valeur))) {
      input.style.borderColor = '#ff5c5c';
      input.title = 'Une valeur numérique est obligatoire.';
      return;
    }

    modificationTerminee = true;

    // Transmettre la correction au serveur.
    socket.emit('modifier_reponse_maitre', {
      code: maitreCode,
      joueurId,
      reponse: valeur
    });

    // Afficher immédiatement la valeur corrigée.
    const nouveauLabel = document.createElement('span');

    nouveauLabel.className = 'reponse-editable';
    nouveauLabel.dataset.reponse = valeur;
    nouveauLabel.textContent = formaterReponse(valeur);
    nouveauLabel.title = 'Double-cliquez pour modifier cette réponse';
    nouveauLabel.style.cursor = 'text';
    nouveauLabel.style.textDecoration = 'underline dotted';
    nouveauLabel.style.textUnderlineOffset = '4px';

    input.replaceWith(nouveauLabel);
  }

  input.addEventListener('blur', enregistrerReponse);

  input.addEventListener('keydown', evenementClavier => {
    if (evenementClavier.key === 'Enter') {
      evenementClavier.preventDefault();
      input.blur();
    }

    if (evenementClavier.key === 'Escape') {
      evenementClavier.preventDefault();

      if (!modificationTerminee) {
        modificationTerminee = true;
        restaurerLabel();
      }
    }
  });
});

socket.on('afficher_revelation', ({ reponse, complement, classement }) => {
  const btnAfficher = document.getElementById('btnAfficher');
  const btnAnnuler = document.getElementById('btnAnnulerQuestion');
  const btnSuivant = document.getElementById('btnSuivant');

  const cadreTimer = document.getElementById('jeuTimerCadre');
  cadreTimer.style.display = 'none';

  btnAfficher.style.display = 'none';
  btnAnnuler.style.display = '';
  btnAnnuler.disabled = false;

  btnSuivant.style.display = '';
  btnSuivant.disabled = false;

    // Mettre à jour les scores et réordonner les lignes.
  const tbody = document.getElementById('jeuJoueursTbody');

  classement.forEach(joueurClassement => {
    const ligne = Array.from(tbody.querySelectorAll('tr')).find(tr =>
      tr.querySelector('.player-name')?.textContent
        === joueurClassement.pseudo
    );

    if (!ligne) return;

    const statut = ligne.querySelector('.col-statut');
    const scoreManche = ligne.querySelector('.col-score-manche');
    const scoreTotal = ligne.querySelector('.col-score-total');

    if (statut) {
      // À la révélation, afficher uniquement l'évolution du classement.
      statut.textContent = joueurClassement.evolution;

      statut.style.fontSize = '1.6em';
      statut.style.fontWeight = '900';
      statut.style.lineHeight = '1';
      statut.style.textAlign = 'center';
      statut.style.padding = '4px 8px';

      if (joueurClassement.evolution === '↑') {
        statut.style.color = '#45d483';
      } else if (joueurClassement.evolution === '↓') {
        statut.style.color = '#ff5c5c';
      } else {
        statut.style.color = '#dfd111';
      }
    }

    if (scoreManche) {
      const score = Number(joueurClassement.scoreManche);

      scoreManche.textContent = score > 0
        ? `+${score}`
        : score;

      // Réinitialiser les effets visuels par défaut.
      scoreManche.style.color = '';
      scoreManche.style.fontWeight = '';
      scoreManche.style.fontSize = '';
      scoreManche.style.textShadow = '';
      scoreManche.style.webkitTextStroke = '';

      if (joueurClassement.toutPile) {
        // Tout pile : effet doré spectaculaire.
        scoreManche.style.color = '#ffd700';
        scoreManche.style.fontWeight = '1000';
        scoreManche.style.fontSize = '1.15em';
        scoreManche.style.webkitTextStroke = '0.7px #8a5a00';
        scoreManche.style.textShadow = `
          1px 1px 0 #8a5a00,
          2px 2px 0 #8a5a00,
          0 0 8px rgba(255, 215, 0, 0.65)
        `;
      } else if (score > 0) {
        scoreManche.style.color = '#45d483';
      } else if (score < 0) {
        scoreManche.style.color = '#ff5c5c';
      }

      const avatar = ligne.querySelector('.avatar-maitre');

      if (avatar) {
        if (score > 0) {
          avatar.src = avatarAvecEtat(avatar.src, 'content');
        } else if (score < 0) {
          avatar.src = avatarAvecEtat(avatar.src, 'decu');
        } else {
          avatar.src = avatarAvecEtat(avatar.src, 'normal');
        }
      }
    }

    if (scoreTotal) {
      scoreTotal.textContent = joueurClassement.scoreTotal;
    }

    // Déplacer la ligne à sa nouvelle position dans le classement.
    tbody.appendChild(ligne);
  });

  // Masquer le chronomètre et afficher la réponse sur la même ligne que le complément.
  const cadreReponse = document.getElementById('jeuReponseCadre');
  const cadreComplement = document.getElementById('jeuComplementCadre');

  cadreTimer.style.display = 'none';

  cadreReponse.style.display = 'flex';
  cadreReponse.style.alignItems = 'center';

  cadreComplement.style.display = 'flex';
  cadreComplement.style.alignItems = 'center';

  cadreReponse.innerHTML = `
    <div style="
      width:100%;
      box-sizing:border-box;
      background:#2b2c32;
      border-radius:16px;
      padding:18px 8px;
      font-size:2.2em;
      font-weight:bold;
      text-align:center;
      overflow-wrap:anywhere;
      border:4px solid #3855d6;
      color:#fff;
      box-shadow:0 2px 13px #0005;
    ">
      ${formaterReponse(reponse)}
    </div>
  `;

  cadreComplement.innerHTML = `
    <div style="
      width:100%;
      box-sizing:border-box;
      font-size:1.18em;
      font-weight:500;
      text-align:left;
      overflow-wrap:anywhere;
      color:#ececec;
    ">
      ${complement}
    </div>
  `;
});

socket.on('question_annulee', ({ classement }) => {
  const tbody = document.getElementById('jeuJoueursTbody');
  const btnAfficher = document.getElementById('btnAfficher');
  const btnAnnuler = document.getElementById('btnAnnulerQuestion');
  const btnSuivant = document.getElementById('btnSuivant');

  // Masquer la colonne du statut tout en conservant l'en-tête Joueur.
  const enteteJoueur = document.getElementById('enteteJoueur');

  if (enteteJoueur) {
    enteteJoueur.style.display = '';
    enteteJoueur.colSpan = 1;
    enteteJoueur.textContent = 'Joueur';
  }

  tbody.querySelectorAll('.col-statut').forEach(cellule => {
    cellule.style.display = 'none';
    cellule.textContent = '';
  });

  tbody.querySelectorAll('.col-statut').forEach(cellule => {
    cellule.style.display = 'none';
    cellule.textContent = '';
  });

  // Restaurer les scores affichés et l'ordre des joueurs.
  classement.forEach(joueurClassement => {
    const ligne = Array.from(tbody.querySelectorAll('tr')).find(tr =>
      tr.querySelector('.player-name')?.textContent
        === joueurClassement.pseudo
    );

    if (!ligne) return;

    const scoreManche = ligne.querySelector('.col-score-manche');
    const scoreTotal = ligne.querySelector('.col-score-total');

    if (scoreManche) {
      scoreManche.textContent = '0';

      // Supprimer tous les effets visuels du bonus "Tout pile".
      scoreManche.style.color = '';
      scoreManche.style.fontWeight = '';
      scoreManche.style.fontSize = '';
      scoreManche.style.textShadow = '';
      scoreManche.style.webkitTextStroke = '';
    }

    const avatar = ligne.querySelector('.avatar-maitre');

    if (avatar) {
      avatar.src = avatarAvecEtat(avatar.src, 'normal');
    }
    if (scoreTotal) {
      scoreTotal.textContent = joueurClassement.scoreTotal;
    }

    tbody.appendChild(ligne);
  });

  // Masquer Réponse et Annuler ; permettre de continuer.
  btnAfficher.style.display = 'none';
  btnAfficher.disabled = true;

  btnAnnuler.style.display = 'none';
  btnAnnuler.disabled = true;

  btnSuivant.style.display = '';
  btnSuivant.disabled = false;
});

// Activer l'alerte visuelle lorsque le timer atteint 5 secondes.
function activerAlerteTimer(element) {
  element.style.color = '#ff3030';

  element.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.28)' }
    ],
    {
      duration: 500,
      iterations: Infinity,
      direction: 'alternate',
      easing: 'ease-in-out'
    }
  );
}

function displayTimer(seconds, onFinish, bonus = false) {
  if (timerInterval !== null) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  const timerDiv = document.getElementById('jeuTimerCadre');
  timerDiv.style.display = 'flex';
  let time = seconds;
  const couleurTimer = bonus ? '#d4af37' : '#3855d6';

  timerDiv.innerHTML = `
      ${bonus ? `
        <div style="
          position:absolute;
          inset:0;
          display:flex;
          align-items:center;
          justify-content:center;
          font-size:4.2em;
          opacity:0.17;
          z-index:0;
          pointer-events:none;
        ">🏆</div>
      ` : ''}

      <svg width="100" height="100" style="position:relative; z-index:1;">
        <circle id="timerCircle" r="45" cx="50" cy="50"
          fill="none"
          stroke="${couleurTimer}"
          stroke-width="7"
          stroke-dasharray="282"
          stroke-dashoffset="0"
          style="transform: rotate(-90deg); transform-origin: 50% 50%;" />
      </svg>

      <div id="timerText" style="
        position:absolute;
        left:0;
        top:0;
        width:100px;
        height:100px;
        display:flex;
        align-items:center;
        justify-content:center;
        font-size:2em;
        font-weight:bold;
        color:#fff;
        z-index:2;
      ">${time}</div>
    `;
  const circle = timerDiv.querySelector('#timerCircle');
  const timerText = timerDiv.querySelector('#timerText');
  let alerteActive = false;
  timerInterval = setInterval(() => {
    time--;
    timerText.innerText = time;

    // Déclencher l'alerte une seule fois à 5 secondes.
    if (time <= 5 && !alerteActive) {
      alerteActive = true;
      activerAlerteTimer(timerText);
    }

    let offset = (time/seconds)*282;
    circle.setAttribute('stroke-dashoffset', `${282-offset}`);
    if (time <= 0) {
      clearInterval(timerInterval);
      timerInterval = null;
      if (onFinish) onFinish();
    }
  }, 1000);
  circle.setAttribute('stroke-dashoffset', `0`);
}

function displayTimerJoueur(debutSaisie, duree) {
  if (timerInterval !== null) {
    clearInterval(timerInterval);
    timerInterval = null;
  }

  const timerText = document.getElementById('timerJoueur');

  if (!timerText) return;

  // Réinitialiser les effets visuels du timer précédent.
  timerText.getAnimations().forEach(animation => animation.cancel());
  timerText.style.color = '#fff';
  timerText.style.transform = '';

  let alerteActive = false;

  const actualiserTimer = () => {
    const tempsRestant = Math.max(
      0,
      Math.ceil((debutSaisie + duree * 1000 - Date.now()) / 1000)
    );

    timerText.textContent = tempsRestant;

    // Déclencher l'alerte une seule fois à 5 secondes.
    if (tempsRestant <= 5 && !alerteActive) {
      alerteActive = true;
      activerAlerteTimer(timerText);
    }

    if (tempsRestant <= 0) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  };

  actualiserTimer();

  timerInterval = setInterval(actualiserTimer, 250);
}

document.addEventListener('click', function(e) {
  if (e.target && e.target.id === 'btnAfficher') {

    // Ne pas révéler tant qu'une modification est invalide ou inachevée.
    const champEnCours = document.querySelector(
      '#jeuJoueursTbody .reponse-edit-input'
    );

    if (champEnCours) {
      alert(
        'Terminez la modification de la réponse avec une valeur numérique avant de continuer.'
      );

      champEnCours.focus();
      return;
    }

    socket.emit('reveler_reponse', {
      code: maitreCode
    });
  }
});

document.addEventListener('click', function(e) {
  if (e.target && e.target.id === "btnAnnulerQuestion") {
    socket.emit('annuler_question', {
      code: maitreCode
    });
  }
});

document.addEventListener('click', function(e) {
  if (e.target && e.target.id === 'btnSuivant') {
    // Éviter plusieurs clics pendant le traitement.
    const btnSuivant = document.getElementById('btnSuivant');
    btnSuivant.disabled = true;

    socket.emit('question_suivante', {
      code: maitreCode
    });
  }
});


socket.on('quizz_termine', ({
  historiqueIds = [],
  resultatsPartie = { gagnants: [], themes: [], joueurs: [] }
} = {}) => {
  if (timerInterval !== null) {
    clearInterval(timerInterval);
    timerInterval = null;
  }

  const gagnants = resultatsPartie.gagnants || [];
  const themes = resultatsPartie.themes || [];
  const joueurs = resultatsPartie.joueurs || [];

  const nomsThemes = {
    'DATES': 'Dates',
    'GEOGRAPHIE': 'Géographie',
    'MONDE VIVANT': 'Monde vivant',
    'ECONOMIE': 'Economie',
    'SCIENCES': 'Sciences',
    'DIVERTISSEMENT': 'Divertissement',
    'SONDAGES': 'Sondages',
    'RECORDS': 'Records',
    'IMPROBABLE': 'Improbable'
  };

  const echapperHTML = valeur => String(valeur ?? '').replace(
    /[&<>"']/g,
    caractere => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[caractere]
  );

  const formatScore = valeur => Number(valeur || 0).toFixed(1);

  const libelleRang = rang => {
    if (rang === 1) return '1er';
    return `${rang}ème`;
  };

  const medaille = rang => {
    if (rang === 1) return '🥇';
    if (rang === 2) return '🥈';
    if (rang === 3) return '🥉';
    return '';
  };

  const themesAvecQuestions = themes.filter(
    theme => Number(theme.nombreQuestions) > 0
  );

  const entetesThemesHTML = themesAvecQuestions.map(theme => `
    <th style="
      padding:12px 10px;
      border-bottom:1px solid #454750;
      border-right:1px solid #707482;
      text-align:center;
      min-width:85px;
      white-space:normal;
    ">
      ${echapperHTML(nomsThemes[theme.theme] || theme.theme)}
      <div style="font-size:0.85em;font-weight:400;margin-top:4px;">
        (${echapperHTML(theme.nombreQuestions)})
      </div>
    </th>
  `).join('');

  const lignesScoresHTML = joueurs.map(joueur => {
    const rang = Number(joueur.rang) || 0;
    const marque = medaille(rang);

    const etatAvatar = rang === 1
      ? 'content'
      : rang === 2 || rang === 3
        ? 'normal'
        : 'decu';

    const avatarFinal = avatarAvecEtat(
      joueur.avatar || '',
      etatAvatar
    );

    const cellulesThemesHTML = themesAvecQuestions.map(theme => {
      const moyenne = Number(
        joueur.moyennesThemes?.[theme.theme] ?? 0
      );

      const moyennes = joueurs.map(j =>
        Number(j.moyennesThemes?.[theme.theme] ?? 0)
      );

      const meilleure = Math.max(...moyennes);
      const plusFaible = Math.min(...moyennes);

      let couleurFond = 'transparent';

      if (meilleure !== plusFaible) {
        if (moyenne === meilleure) {
          couleurFond = '#174d35';
        } else if (moyenne === plusFaible) {
          couleurFond = '#612d35';
        }
      }

      return `
        <td style="
          padding:12px 10px;
          text-align:center;
          background:${couleurFond};
          border-bottom:1px solid #353740;
          border-right:1px solid #707482;
          font-variant-numeric:tabular-nums;
        ">
          ${echapperHTML(formatScore(moyenne))}
        </td>
      `;
    }).join('');

    return `
      <tr data-joueur-id="${joueur.joueurId || ''}">
        <td style="
          width:42px;
          padding:10px 4px;
          text-align:center;
          border-bottom:1px solid #353740;
          font-weight:800;
          white-space:nowrap;
          font-size:${marque ? '2em' : '1em'};
        ">
          ${marque || echapperHTML(libelleRang(rang))}
        </td>

        <td style="
          padding:10px 6px;
          border-bottom:1px solid #353740;
          width:210px;
          max-width:210px;
        ">
          <div style="
            display:flex;
            align-items:center;
            gap:8px;
            min-width:0;
          ">
            <img
              src="${echapperHTML(avatarFinal)}"
              alt=""
              style="
                width:48px;
                height:48px;
                object-fit:cover;
                border-radius:50%;
                flex-shrink:0;
              "
            >
            <span
              title="${echapperHTML(joueur.pseudo)}"
              style="
                display:block;
                min-width:0;
                max-width:140px;
                overflow:hidden;
                text-overflow:ellipsis;
                white-space:nowrap;
                font-weight:600;
                font-size:1.4em;
              "
            >${echapperHTML(joueur.pseudo)}</span>
            <span class="connection-status" style="color:#ff5c5c; font-size:0.8em;">
              ${joueur.connecte ? '' : ' (Déconnecté)'}
            </span>
          </div>
        </td>

        <td style="
          padding:12px 10px;
          text-align:center;
          font-weight:800;
          font-size:1.4em;
          border-bottom:1px solid #353740;
          border-right:2px solid #707482;
          white-space:nowrap;
        ">
          ${echapperHTML(joueur.scoreTotal)}
        </td>

        ${cellulesThemesHTML}
      </tr>
    `;
  }).join('');

  const titreGagnants = gagnants.length === 0
    ? 'Partie terminée !'
    : gagnants.length === 1
      ? `${gagnants[0]} remporte la partie !`
      : `${gagnants.slice(0, -1).join(', ')} et ${gagnants[gagnants.length - 1]} remportent la partie !`;

  pageJeuMaitre.innerHTML = `
    <div style="
      width:100%;
      max-width:1400px;
      box-sizing:border-box;
      margin:0 auto;
      padding:12px;
    ">
      <h1 style="
        text-align:center;
        font-size:clamp(1.5em, 3vw, 2.4em);
        margin:10px 0 30px;
        overflow-wrap:anywhere;
      ">
        ${echapperHTML(titreGagnants)}
      </h1>

      <div style="
        width:100%;
        min-width:0;
        border:1px solid #454750;
        border-radius:14px;
        padding:12px;
        box-sizing:border-box;
      ">
        <div style="overflow-x:auto;width:100%;">
          <table style="
            width:100%;
            border-collapse:collapse;
            text-align:left;
          ">
            <thead>
              <tr>
                <th
                  colspan="3"
                  style="
                    padding:12px 10px;
                    text-align:center;
                    border-bottom:1px solid #454750;
                    border-right:2px solid #707482;
                  "
                >
                  Classement final
                </th>
                <th
                  colspan="${themesAvecQuestions.length}"
                  style="
                    padding:12px 10px;
                    text-align:center;
                    border-bottom:1px solid #454750;
                  "
                >
                  Détail des scores
                </th>
              </tr>
              <tr>
                <th style="padding:8px 4px;border-bottom:1px solid #454750;"></th>
                <th style="padding:8px 6px;border-bottom:1px solid #454750;"></th>
                <th style="
                  padding:8px 10px;
                  text-align:center;
                  border-bottom:1px solid #454750;
                  border-right:2px solid #707482;
                ">
                  Total
                </th>
                ${entetesThemesHTML}
              </tr>
            </thead>
            <tbody>
              ${lignesScoresHTML || `
                <tr>
                  <td colspan="${3 + themesAvecQuestions.length}"
                      style="padding:12px;">
                    Aucun joueur à afficher.
                  </td>
                </tr>
              `}
            </tbody>
          </table>
        </div>
      </div>

      <div style="
        display:flex;
        flex-wrap:wrap;
        gap:12px;
        justify-content:center;
        margin-top:28px;
      ">
        <button id="btnNouvellePartie">
          Nouvelle partie
        </button>

        <button id="btnTelechargerHistorique">
          Télécharger l'historique
        </button>
      </div>

    </div>
  `;

  document.getElementById('btnNouvellePartie').onclick = () => {
    pageJeuMaitre.style.display = 'none';
    parametresPage.style.display = 'flex';

    socket.emit('nouvelle_partie_configuration', {
      code: maitreCode
    });
  };

  document.getElementById('btnTelechargerHistorique').onclick = () => {
    const ids = [
      ...new Set(
        historiqueIds
          .map(id => String(id).trim())
          .filter(id => id !== '')
      )
    ];

    const contenu = ids.join(';');
    const fichier = new Blob(
      [contenu],
      { type: 'text/plain;charset=utf-8' }
    );

    const url = URL.createObjectURL(fichier);
    const lien = document.createElement('a');
    const date = new Date().toISOString().slice(0, 10);

    lien.href = url;
    lien.download = `historique-questions-${date}.txt`;

    document.body.appendChild(lien);
    lien.click();
    lien.remove();

    URL.revokeObjectURL(url);
  };
});

socket.on('joueur_logout', () => {
  supprimerJetonReconnexion(currentLobbyCode, joueurPseudo);
  joueurPage.style.display = "none";
  homePage.style.display = "flex";
  avatarsContainer.innerHTML = "";
  selectedAvatar = null;
  joueurPseudo = null;
  joueurAvatar = null;
  isQuizzStarted = false;
  codeInput.value = "";
  errorCodeDiv.innerText = "";
});