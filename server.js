const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);
const path = require('path');
const fs = require('fs');
const {
  randomUUID,
  randomBytes,
  createHash,
  timingSafeEqual
} = require('crypto');

app.use(express.static(path.join(__dirname, 'public')));

function generateCode() {
  return Array.from({length: 6}, () =>
    String.fromCharCode(65 + Math.floor(Math.random() * 26))
  ).join('');
}

function getNormalAvatars() {
  const avatarDir = path.join(__dirname, 'public', 'Avatars');
  try {
    return fs.readdirSync(avatarDir)
      .filter(file => file.includes('normal'))
      .map(file => `/Avatars/${file}`);
  } catch (e) {
    return [];
  }
}

function getThemeImages() {
  const themeDir = path.join(__dirname, 'public', 'Themes');
  const files = fs.existsSync(themeDir) ? fs.readdirSync(themeDir) : [];
  const result = {};
  files.forEach(file => {
    const m = /^([^.]+)\.(png|jpg|jpeg|webp)$/i.exec(file);
    if (m) {
      result[m[1].toUpperCase()] = `/Themes/${file}`;
    }
  });
  return result;
}

const QUESTIONS_PATH = path.join(__dirname, 'public', 'Questions', 'questions.json');

function loadQuestions() {
  try {
    const raw = fs.readFileSync(QUESTIONS_PATH, 'utf8');
    const questions = JSON.parse(raw);

    // Vérifier que la racine du fichier est un tableau.
    if (!Array.isArray(questions)) {
      throw new Error(
        'Le fichier doit contenir un tableau JSON de questions.'
      );
    }

    const ids = new Set();

    // Vérifier chaque question avant de la rendre disponible.
    questions.forEach((q, index) => {
      const numero = index + 1;

      if (q === null || typeof q !== 'object' || Array.isArray(q)) {
        throw new Error(
          `La question ${numero} doit être un objet JSON.`
        );
      }

      if (q.id === undefined || q.id === null ||
          String(q.id).trim() === '') {
        throw new Error(
          `La question ${numero} n'a pas d'identifiant.`
        );
      }

      const id = String(q.id).trim();

      if (ids.has(id)) {
        throw new Error(
          `L'identifiant "${id}" est présent plusieurs fois.`
        );
      }

      ids.add(id);

      if (typeof q.theme !== 'string' || q.theme.trim() === '') {
        throw new Error(
          `La question ${numero} n'a pas de thème valide.`
        );
      }

      if (typeof q.question !== 'string' || q.question.trim() === '') {
        throw new Error(
          `Le texte de la question ${numero} est absent ou invalide.`
        );
      }

      if (typeof q.reponse !== 'number' ||
          !Number.isFinite(q.reponse)) {
        throw new Error(
          `La réponse de la question ${numero} doit être numérique.`
        );
      }

      if (typeof q.complement !== 'string') {
        throw new Error(
          `Le complément de la question ${numero} doit être du texte.`
        );
      }
    });

    // Normaliser les identifiants et les thèmes.
    return questions.map(q => ({
      ...q,
      id: String(q.id).trim(),
      theme: q.theme.trim()
    }));

  } catch (e) {
    console.error(
      'Erreur lors du chargement de la base de questions :',
      e.message
    );

    return [];
  }
}


function joueurEstValide(reponse) {
  if (typeof reponse !== 'string' && typeof reponse !== 'number') {
    return false;
  }

  const valeur = String(reponse).trim().replace(',', '.');

  return valeur !== '' && Number.isFinite(Number(valeur));
}


function convertirEnNombre(valeur) {
  if (typeof valeur !== 'string' && typeof valeur !== 'number') {
    return null;
  }

  const texte = String(valeur).trim().replace(',', '.');

  if (texte === '') return null;

  const nombre = Number(texte);
  return Number.isFinite(nombre) ? nombre : null;
}

function scorePourRang(nbJoueurs, rangIndex) {
  if (nbJoueurs <= 1) return 0;

  // Cas particulier du barème à 2 joueurs : +1, 0.
  if (nbJoueurs === 2) {
    return rangIndex === 0 ? 1 : 0;
  }

  // Effectif impair : un seul zéro au milieu.
  if (nbJoueurs % 2 === 1) {
    return Math.floor(nbJoueurs / 2) - rangIndex;
  }

  // Effectif pair : deux zéros au milieu.
  const milieu = nbJoueurs / 2;

  return rangIndex < milieu
    ? milieu - 1 - rangIndex
    : milieu - rangIndex;
}

function calculerScoresManche(lobby, reponseCorrecte) {
  const scores = {};
  const joueurs = lobby.joueurs;
  const nbJoueurs = joueurs.length;

  if (nbJoueurs === 0) return scores;

  const valeurCorrecte = convertirEnNombre(reponseCorrecte);

  if (valeurCorrecte === null) {
    console.error(
      'Réponse correcte non numérique pour le calcul des scores.'
    );
    return scores;
  }

  const valides = [];
  const invalides = [];

  joueurs.forEach(joueur => {
    const saisie = lobby.manche.reponses[joueur.joueurId];

    const valeur = saisie && saisie.valide
      ? convertirEnNombre(saisie.reponse)
      : null;

    if (valeur === null) {
      invalides.push(joueur);
    } else {
      valides.push({
        joueur,
        ecart: Math.abs(valeur - valeurCorrecte)
      });
    }
  });

  // Aucun joueur n'a donné de réponse valide :
  // tous reçoivent le score maximal.
  if (valides.length === 0) {
    const scoreMaximal = scorePourRang(nbJoueurs, 0);

    joueurs.forEach(joueur => {
      scores[joueur.joueurId] = scoreMaximal;
    });

    return scores;
  }

  // Classement de la réponse la plus proche à la plus éloignée.
  valides.sort((a, b) => a.ecart - b.ecart);

  let debutGroupe = 0;

  while (debutGroupe < valides.length) {
    let finGroupe = debutGroupe;

    // Regrouper les réponses ayant le même écart.
    while (
      finGroupe + 1 < valides.length &&
      Math.abs(
        valides[finGroupe + 1].ecart -
        valides[debutGroupe].ecart
      ) < 1e-9
    ) {
      finGroupe++;
    }

    // Le groupe reçoit le score correspondant à sa première position.
    // Une réponse exacte bénéficie du double du score maximal.
    const toutPile = valides[debutGroupe].ecart < 1e-9;

    const score = toutPile
      ? scorePourRang(nbJoueurs, 0) * 2
      : scorePourRang(nbJoueurs, debutGroupe);

    for (let i = debutGroupe; i <= finGroupe; i++) {
      scores[valides[i].joueur.joueurId] = score;
    }

    debutGroupe = finGroupe + 1;
  }

  // Les réponses invalides ou absentes reçoivent le score
  // après le dernier groupe ayant fourni une réponse valide.
  const scoreSansReponse = scorePourRang(
    nbJoueurs,
    valides.length
  );

  invalides.forEach(joueur => {
    scores[joueur.joueurId] = scoreSansReponse;
  });

  return scores;
}

function construireResultatsPartie(lobby) {
  const themes = Object.entries(lobby.scoresCategories || {})
    .filter(([, stats]) => stats.nombreQuestions > 0)
    .map(([theme, stats]) => ({
      theme,
      nombreQuestions: stats.nombreQuestions
    }));

  const joueurs = lobby.joueurs.map(joueur => {
    const moyennesThemes = {};

    themes.forEach(({ theme }) => {
      const stats = lobby.scoresCategories[theme];
      const somme = stats.sommesScores[joueur.joueurId] ?? 0;

      moyennesThemes[theme] =
        somme / stats.nombreQuestions;
    });

    return {
      joueurId: joueur.joueurId,
      socketId: joueur.socketId,
      connecte: joueur.connecte,
      pseudo: joueur.pseudo,
      avatar: joueur.avatar,
      scoreTotal: lobby.scoresTotaux[joueur.joueurId] ?? 0,
      moyennesThemes
    };
  });

  // Classer les joueurs par score total décroissant.
  joueurs.sort((a, b) => b.scoreTotal - a.scoreTotal);

  // Classement à égalité : 1er, 1er, 3e, par exemple.
  joueurs.forEach((joueur, index) => {
    if (
      index > 0 &&
      joueur.scoreTotal === joueurs[index - 1].scoreTotal
    ) {
      joueur.rang = joueurs[index - 1].rang;
    } else {
      joueur.rang = index + 1;
    }
  });

  const gagnants = joueurs.length > 0
    ? joueurs
        .filter(joueur =>
          joueur.scoreTotal === joueurs[0].scoreTotal
        )
        .map(joueur => joueur.pseudo)
    : [];

  return {
    gagnants,
    themes,
    joueurs
  };
}

function tousLesJoueursOntRepondu(lobby) {
  return lobby.joueurs.length > 0 &&
    lobby.joueurs.every(j => {
      const reponse = lobby.manche.reponses[j.joueurId];
      return reponse && reponse.valide;
    });
}

function demarrerResaisieBonus(code) {
  const lobby = lobbies[code];

  if (!lobby) return false;

  // Les joueurs Podium et Espion ont accès à la phase bonus.
  const joueursBonus = lobby.joueurs.filter(
    joueur =>
      ['podium', 'espion'].includes(joueur.jokerManche) &&
      (lobby.jokersAutorises || ['chaudFroid', 'podium', 'espion'])
        .includes(joueur.jokerManche)
  );

  if (joueursBonus.length === 0) return false;

  const joueursPodium = joueursBonus.filter(
    joueur => joueur.jokerManche === 'podium'
  );

  const question = lobby.questions[lobby.questionIndex];
  if (!question) return false;

  const valeurCorrecte = convertirEnNombre(question.reponse);
  if (valeurCorrecte === null) return false;

  // Calculer les rangs uniquement si au moins un joueur
  // a choisi le joker Podium.
  const rangs = {};

  if (joueursPodium.length > 0) {
    const reponsesValides = [];
    const joueursSansReponse = [];

    lobby.joueurs.forEach(joueur => {
      const saisie = lobby.manche.reponses[joueur.joueurId];

      const valeur = saisie && saisie.valide
        ? convertirEnNombre(saisie.reponse)
        : null;

      if (valeur === null) {
        joueursSansReponse.push(joueur);
      } else {
        reponsesValides.push({
          joueurId: joueur.joueurId,
          ecart: Math.abs(valeur - valeurCorrecte)
        });
      }
    });

    reponsesValides.sort((a, b) => a.ecart - b.ecart);

    let debutGroupe = 0;

    while (debutGroupe < reponsesValides.length) {
      let finGroupe = debutGroupe;

      while (
        finGroupe + 1 < reponsesValides.length &&
        Math.abs(
          reponsesValides[finGroupe + 1].ecart -
          reponsesValides[debutGroupe].ecart
        ) < 1e-9
      ) {
        finGroupe++;
      }

      const rang = debutGroupe + 1;

      for (let i = debutGroupe; i <= finGroupe; i++) {
        rangs[reponsesValides[i].joueurId] = rang;
      }

      debutGroupe = finGroupe + 1;
    }

    if (joueursSansReponse.length > 0) {
      const rangDernier = reponsesValides.length + 1;

      joueursSansReponse.forEach(joueur => {
        rangs[joueur.joueurId] = rangDernier;
      });
    }
  }

  lobby.manche.rangsPodium = rangs;

  // Démarrer la phase bonus.
  const duree = lobby.dureeBonus ?? 15;
  const debutResaisie = Date.now();

  lobby.manche.phase = 'resaisieBonus';
  lobby.manche.debutResaisiePodium = debutResaisie;

  // Informer chaque joueur de ses droits pendant cette phase.
  lobby.joueurs.forEach(joueur => {
    const autorise =
      joueur.jokerManche === 'podium' ||
      joueur.jokerManche === 'espion';

    emettreAuJoueur(joueur, 'debut_resaisie_bonus', {
      duree,
      debutResaisie,
      autorise,
      joker: autorise ? joueur.jokerManche : null,
      rang: joueur.jokerManche === 'podium'
        ? rangs[joueur.joueurId]
        : null
    });
  });

  // Informer le maître du démarrage du chronomètre.
  io.to(lobby.maitreId).emit('debut_resaisie_bonus', {
    duree,
    debutResaisie
  });

  // Le chronomètre va toujours jusqu'à son terme.
  lobby.manche.timer = setTimeout(() => {
    terminerSaisie(code, 'bonus');
  }, duree * 1000);

  return true;
}

function terminerSaisie(code, raison) {
  const lobby = lobbies[code];

  if (
    !lobby ||
    !['saisie', 'resaisieBonus'].includes(lobby.manche.phase)
  ) {
    return;
  }

  if (lobby.manche.timer) {
    clearTimeout(lobby.manche.timer);
    lobby.manche.timer = null;
  }

  lobby.manche.phase = 'comparaison';

  io.to(lobby.maitreId).emit('fin_saisie', {
    raison,
    reponses: lobby.joueurs.map(j => ({
      pseudo: j.pseudo,
      joueurId: j.joueurId,
      reponse: lobby.manche.reponses[j.joueurId]?.reponse ?? null,
      valide: lobby.manche.reponses[j.joueurId]?.valide ?? false,
      joker: j.jokerManche
    }))
  });

  lobby.joueurs.forEach(j => {
    emettreAuJoueur(j, 'fin_saisie_joueur');
  });
}

function arreterSaisie(code, raison) {
  const lobby = lobbies[code];

  if (!lobby || lobby.manche.phase !== 'saisie') {
    return;
  }

  if (lobby.manche.timer) {
    clearTimeout(lobby.manche.timer);
    lobby.manche.timer = null;
  }

  // À la fin du chronomètre, récupérer les dernières saisies
  // valides des joueurs n'ayant pas terminé leur joker Chaud / froid.
  if (raison === 'chrono') {
    Object.entries(lobby.manche.reponsesEnAttenteChaudFroid)
      .forEach(([joueurId, reponse]) => {
        lobby.manche.reponses[joueurId] = {
          reponse,
          valide: true
        };
      });
  }

  // Si au moins un joueur a choisi Podium ou Espion, ouvrir la resaisie.
  if (demarrerResaisieBonus(code)) {
    return;
  }

  // Sinon, terminer directement la saisie.
  terminerSaisie(code, raison);
}

let lobbies = {}; // { code: { maitreId, joueurs: [{pseudo, avatar, socketId}] } }
let socketToLobby = {}; // socketId -> code

// Envoyer un événement uniquement si le joueur est actuellement connecté.
function emettreAuJoueur(joueur, evenement, ...donnees) {
  if (!joueur || !joueur.connecte || !joueur.socketId) {
    return;
  }

  io.to(joueur.socketId).emit(evenement, ...donnees);
}

// Normaliser un pseudo pour les recherches de reconnexion.
function normaliserPseudo(pseudo) {
  return String(pseudo || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Créer l'empreinte d'un jeton de reconnexion.
function calculerEmpreinteJeton(jeton) {
  return createHash('sha256').update(jeton).digest('hex');
}

// Vérifier un jeton sans comparaison classique vulnérable
// aux différences de temps d'exécution.
function verifierJeton(jeton, empreinteStockee) {
  if (
    typeof jeton !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(jeton) ||
    typeof empreinteStockee !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(empreinteStockee)
  ) {
    return false;
  }

  const empreinteRecue = Buffer.from(
    calculerEmpreinteJeton(jeton),
    'hex'
  );

  const empreinteAttendue = Buffer.from(
    empreinteStockee,
    'hex'
  );

  return timingSafeEqual(empreinteRecue, empreinteAttendue);
}

// Ne jamais transmettre l'empreinte du jeton au maître.
function joueursPourMaitre(joueurs) {
  return joueurs.map(({ jetonReconnexionHash, ...joueurPublic }) => joueurPublic);
}

function creerEtatManche() {
  return {
    phase: 'attente',
    reponses: {},
    essaisChaudFroid: {},
    reponsesEnAttenteChaudFroid: {},
    rangsPodium: {},
    debutResaisiePodium: null,
    timer: null,
    debutSaisie: null
  };
}

function notifierEspion(lobby, cibleJoueurId, reponse) {
  lobby.joueurs.forEach(joueur => {
    if (
      joueur.jokerManche === 'espion' &&
      joueur.espionCibleManche === cibleJoueurId
    ) {
      emettreAuJoueur(joueur, 'mise_a_jour_espion', {
        reponse
      });
    }
  });
}

io.on('connection', (socket) => {
  socket.on('maitre_create', () => {
    let code;
    do {
      code = generateCode();
    } while (lobbies[code]);
    lobbies[code] = {
      maitreId: socket.id,
      joueurs: [],
      partieEnCours: false,
      reconnexionActive: false,
      dureeSaisie: 40,
      dureeBonus: 15,
      jokersAutorises: ['chaudFroid', 'podium', 'espion'],
      questions: [],
      historiqueQuestions: [],
      questionIndex: 0,
      scoresTotaux: {},
      scoresManche: {},
      scoresTotauxAvantManche: null,
      ordreJoueursAvantManche: null,
      scoresCategories: {},
      manche: creerEtatManche()
    };
    socketToLobby[socket.id] = code;
    socket.emit('maitre_code', code);
    io.to(socket.id).emit('players', []);
    socket.emit('theme_images', getThemeImages());
  });

  socket.on('request_theme_images', () => {
    socket.emit('theme_images', getThemeImages());
  });

  socket.on('maitre_delete', () => {
    const code = socketToLobby[socket.id];
    if (code && lobbies[code] && lobbies[code].maitreId === socket.id) {
      lobbies[code].joueurs.forEach(j => {
        emettreAuJoueur(j, 'errorCode', 'Code non valide');
        emettreAuJoueur(j, 'joueur_logout');
      });
      delete lobbies[code];
    }
    delete socketToLobby[socket.id];
    socket.emit('maitre_code', null);
  });

  socket.on('requestNormalAvatars', () => {
    socket.emit('normalAvatars', getNormalAvatars());
  });

  socket.on('verifier_code_lobby', ({ code }) => {
    code = String(code || '').trim().toUpperCase();

    const lobby = lobbies[code];

    if (!lobby) {
      socket.emit('code_lobby_refuse', {
        code,
        message: 'Code non valide.'
      });
      return;
    }

    // Refuser toute nouvelle inscription dès l'entrée en configuration.
    if (lobby.reconnexionActive || lobby.partieEnCours) {
      socket.emit('code_lobby_refuse', {
        code,
        message: 'Cette partie a déjà été lancée. Il n’est plus possible de la rejoindre.'
      });
      return;
    }

    socket.emit('code_lobby_valide', { code });
  });

  socket.on('rechercher_lobbies_joueur', ({ pseudo }) => {
    const pseudoRecherche = normaliserPseudo(pseudo);

    if (!pseudoRecherche) {
      socket.emit('resultat_recherche_lobbies', []);
      return;
    }

    const lobbiesTrouves = Object.entries(lobbies)
      .filter(([code, lobby]) =>
        lobby.reconnexionActive &&
        lobby.joueurs.some(joueur =>
          normaliserPseudo(joueur.pseudo) === pseudoRecherche
        )
      )
      .map(([code]) => ({ code }));

    socket.emit('resultat_recherche_lobbies', lobbiesTrouves);
  });

  socket.on('joueur_join', ({ pseudo, code, avatar, jeton }) => {
    code = String(code || '').trim().toUpperCase();

    if (!lobbies[code]) {
      socket.emit('errorCode', 'Code non valide');
      return;
    }

    const lobby = lobbies[code];
    const pseudoNormalise = normaliserPseudo(pseudo);

    if (!pseudoNormalise) {
      socket.emit('errorCode', 'Pseudo invalide');
      return;
    }

    // Rechercher un joueur avec le même pseudo normalisé.
    let joueur = lobby.joueurs.find(
      j => normaliserPseudo(j.pseudo) === pseudoNormalise
    );
    // Aucune inscription classique n'est possible dès l'entrée
    // en configuration. La reconnexion authentifiée utilise
    // un événement distinct : reconnecter_joueur.
    if (lobby.reconnexionActive || lobby.partieEnCours) {
      socket.emit(
        'errorCode',
        'Cette partie a déjà été lancée. Il n’est plus possible de la rejoindre.'
      );
      return;
    }
    let jetonValide;

    if (joueur) {
      // Un joueur déjà connu doit obligatoirement présenter
      // son jeton privé pour récupérer son identité.
      jetonValide = verifierJeton(
        jeton,
        joueur.jetonReconnexionHash
      );

      if (!jetonValide) {
        socket.emit(
          'errorCode',
          'Reconnexion impossible : identité non vérifiée.'
        );
        return;
      }

      // Le jeton est valide : rattacher le joueur à ce socket.
      joueur.avatar = avatar;
      joueur.socketId = socket.id;
      joueur.connecte = true;

      if (!joueur.joueurId) {
        joueur.joueurId = randomUUID();
      }

      if (!Array.isArray(joueur.jokersUtilises)) {
        joueur.jokersUtilises = [];
      }

      if (joueur.jokerManche === undefined) {
        joueur.jokerManche = null;
      }

    } else {
      // Première connexion de ce pseudo dans ce lobby :
      // créer un nouveau jeton privé.
      jeton = randomBytes(32).toString('hex');

      joueur = {
        joueurId: randomUUID(),
        pseudo,
        avatar,
        socketId: socket.id,
        connecte: true,
        jetonReconnexionHash: calculerEmpreinteJeton(jeton),
        jokersUtilises: [],
        jokerManche: null
      };

      lobby.joueurs.push(joueur);
    }

    socketToLobby[socket.id] = code;

    // Envoyer au maître uniquement les informations publiques.
    io.to(lobby.maitreId).emit(
      'players',
      joueursPourMaitre(lobby.joueurs)
    );

    // Envoyer le jeton en clair uniquement au navigateur du joueur.
    socket.emit('joueur_join_ok', {
      code,
      joueurId: joueur.joueurId,
      pseudo: joueur.pseudo,
      avatar: joueur.avatar,
      jeton
    });
  });


  // --- Reconnexion directe d'un joueur déjà connu ---
  socket.on('reconnecter_joueur', ({ pseudo, code, jeton }) => {
    code = String(code || '').trim().toUpperCase();

    const lobby = lobbies[code];

    if (!lobby || !lobby.reconnexionActive) {
      socket.emit('reconnexion_refusee',
        'Cette partie n’est plus disponible.');
      return;
    }

    const pseudoNormalise = normaliserPseudo(pseudo);

    const joueur = lobby.joueurs.find(
      j => normaliserPseudo(j.pseudo) === pseudoNormalise
    );

    if (
      !joueur ||
      !verifierJeton(jeton, joueur.jetonReconnexionHash)
    ) {
      socket.emit('reconnexion_refusee',
        'Reconnexion impossible : identité non vérifiée.');
      return;
    }

    // Retirer l'ancien rattachement éventuel de ce joueur.
    if (joueur.socketId) {
      delete socketToLobby[joueur.socketId];
    }

    // Rattacher le joueur à son nouveau socket.
    joueur.socketId = socket.id;
    joueur.connecte = true;
    socketToLobby[socket.id] = code;

    // Actualiser la liste du maître.
    io.to(lobby.maitreId).emit(
      'players',
      joueursPourMaitre(lobby.joueurs)
    );

    // Confirmer l'identité au navigateur.
    socket.emit('joueur_join_ok', {
      code,
      joueurId: joueur.joueurId,
      pseudo: joueur.pseudo,
      avatar: joueur.avatar,
      jeton
    });

    // Restaurer d'abord l'affichage de base : avatar + pseudo.
    socket.emit('quizz_started');

    const phase = lobby.manche.phase;
    const joueurId = joueur.joueurId;

    // Restaurer l'état visuel de l'avatar si nécessaire.
    if (phase === 'revelation') {
      const score = lobby.scoresManche[joueurId] ?? 0;

      socket.emit('changer_etat_avatar_joueur', {
        etat: score > 0
          ? 'content'
          : score < 0
            ? 'decu'
            : 'normal'
      });
    }

    if (phase === 'termine') {
      const resultats = construireResultatsPartie(lobby);
      const resultat = resultats.joueurs.find(
        j => j.joueurId === joueurId
      );

      if (resultat) {
        socket.emit('changer_etat_avatar_joueur', {
          etat: resultat.rang === 1
            ? 'content'
            : resultat.rang === 2 || resultat.rang === 3
              ? 'normal'
              : 'decu'
        });
      }
    }

    // Restaurer la saisie normale si le chronomètre est actif.
    if (phase === 'saisie') {
      socket.emit('afficher_saisie_joueur', {
        code,
        duree: lobby.dureeSaisie ?? 40,
        debutSaisie: lobby.manche.debutSaisie,
        theme: lobby.questions[lobby.questionIndex]?.theme || '',
        jokersAutorises: lobby.jokersAutorises,
        jokersUtilises: joueur.jokersUtilises || []
      });

      // Restaurer le joker déjà sélectionné, le cas échéant.
      if (joueur.jokerManche) {
        socket.emit('joker_selectionne', {
          joker: joueur.jokerManche,
          jokersUtilises: joueur.jokersUtilises || []
        });

        if (joueur.jokerManche === 'espion') {
          const cible = lobby.joueurs.find(
            j => j.joueurId === joueur.espionCibleManche
          );

          const reponseCible = cible
            ? lobby.manche.reponses[cible.joueurId]
            : null;

          if (reponseCible && reponseCible.valide) {
            socket.emit('mise_a_jour_espion', {
              reponse: reponseCible.reponse
            });
          }
        }

        if (joueur.jokerManche === 'chaudFroid') {
          const essais =
            lobby.manche.essaisChaudFroid[joueurId] ?? 0;

          const reponseEnAttente =
            lobby.manche.reponsesEnAttenteChaudFroid[joueurId];

          if (reponseEnAttente !== undefined) {
            const question = lobby.questions[lobby.questionIndex];
            const valeurSaisie = convertirEnNombre(reponseEnAttente);
            const valeurCorrecte = convertirEnNombre(question?.reponse);

            if (valeurSaisie !== null && valeurCorrecte !== null) {
              const indice = valeurSaisie < valeurCorrecte
                ? 'plus'
                : valeurSaisie > valeurCorrecte
                  ? 'moins'
                  : 'parfait';

              socket.emit('indice_chaud_froid', { indice });
            }
          } else if (
            essais >= 2 &&
            lobby.manche.reponses[joueurId]?.valide
          ) {
            socket.emit('chaud_froid_reponse_finale');
          }
        }
      }
    }

    // Restaurer la phase bonus Podium / Espion.
    if (phase === 'resaisieBonus') {
      const autorise = ['podium', 'espion'].includes(
        joueur.jokerManche
      );

      if (autorise) {
        socket.emit('afficher_saisie_joueur', {
          code,
          duree: lobby.dureeBonus ?? 15,
          debutSaisie: lobby.manche.debutResaisiePodium,
          theme: lobby.questions[lobby.questionIndex]?.theme || '',
          jokersAutorises: lobby.jokersAutorises,
          jokersUtilises: joueur.jokersUtilises || []
        });

        socket.emit('joker_selectionne', {
          joker: joueur.jokerManche,
          jokersUtilises: joueur.jokersUtilises || []
        });

        if (joueur.jokerManche === 'espion') {
          const cible = lobby.joueurs.find(
            j => j.joueurId === joueur.espionCibleManche
          );

          const reponseCible = cible
            ? lobby.manche.reponses[cible.joueurId]
            : null;

          if (reponseCible && reponseCible.valide) {
            socket.emit('mise_a_jour_espion', {
              reponse: reponseCible.reponse
            });
          }
        }
      }

      socket.emit('debut_resaisie_bonus', {
        duree: lobby.dureeBonus ?? 15,
        debutResaisie: lobby.manche.debutResaisiePodium,
        autorise,
        joker: autorise ? joueur.jokerManche : null,
        rang: joueur.jokerManche === 'podium'
          ? lobby.manche.rangsPodium[joueurId]
          : null
      });
    }
  });

  socket.on('joueur_logout', () => {
    const code = socketToLobby[socket.id];

    if (code && lobbies[code]) {
      lobbies[code].joueurs = lobbies[code].joueurs.filter(j => j.socketId !== socket.id);
      io.to(lobbies[code].maitreId).emit(
        'players',
        joueursPourMaitre(lobbies[code].joueurs)
      );
    }

    delete socketToLobby[socket.id];
    socket.emit('joueur_logout');
  });

  socket.on('disconnect', (reason) => {
    const code = socketToLobby[socket.id];

    if (code && lobbies[code]) {
      if (lobbies[code].maitreId === socket.id) {
        // Le maître quitte : comportement actuel conservé.
        lobbies[code].joueurs.forEach(j => {
          emettreAuJoueur(j, 'errorCode', 'Code non valide');
          emettreAuJoueur(j, 'joueur_logout');
        });

        delete lobbies[code];
      } else {
        // Un joueur quitte involontairement :
        // il reste dans le lobby, mais passe hors ligne.
        const joueur = lobbies[code].joueurs.find(
          j => j.socketId === socket.id
        );

        if (joueur) {
          joueur.connecte = false;
          joueur.socketId = null;
        }

        // Informer le maître de la nouvelle liste des joueurs.
        io.to(lobbies[code].maitreId).emit(
          'players',
          joueursPourMaitre(lobbies[code].joueurs)
        );
      }

      delete socketToLobby[socket.id];
    }
  });

  socket.on('quizz_started', ({ code }) => {
    const lobby = lobbies[code];

    // Seul le maître peut signaler le démarrage du quiz.
    if (!lobby || lobby.maitreId !== socket.id) return;
    lobby.reconnexionActive = true;
    lobby.joueurs.forEach(j => {
      emettreAuJoueur(j, 'quizz_started');
    });
  });

  socket.on('param_retour', ({ code }) => {
    const lobby = lobbies[code];

    // Seul le maître peut demander le retour aux paramètres.
    if (!lobby || lobby.maitreId !== socket.id) return;
    lobby.reconnexionActive = false;
    io.to(lobby.maitreId).emit('param_retour_maitre');
    lobby.joueurs.forEach(j => {
      emettreAuJoueur(j, 'param_retour_joueurs');
    });
  });

  socket.on('nouvelle_partie_configuration', ({ code }) => {
    const lobby = lobbies[code];

    // Seul le maître peut demander une nouvelle partie.
    if (!lobby || lobby.maitreId !== socket.id) return;

    // Arrêter un éventuel chronomètre résiduel.
    if (lobby.manche && lobby.manche.timer) {
      clearTimeout(lobby.manche.timer);
    }

    // Préparer une nouvelle partie.
    lobby.partieEnCours = false;
    lobby.manche = creerEtatManche();

    lobby.joueurs.forEach(joueur => {
      emettreAuJoueur(joueur, 'nouvelle_partie_attente_joueur');
    });
  });
  
  socket.on('demarrer_quizz', ({
    code,
    nbQuestions,
    themes,
    historiqueIds,
    dureeSaisie,
    dureeBonus,
    jokersAutorises
  }) => {
    const lobby = lobbies[code];

    // Vérifier que la demande vient du maître de cette partie.
    if (!lobby || lobby.maitreId !== socket.id) return;

    // Ignorer les demandes de démarrage répétées.
    if (lobby.partieEnCours) return;

    // Enregistrer les jokers autorisés pour toute la partie.
    const jokersConnus = ['chaudFroid', 'podium', 'espion'];

    lobby.jokersAutorises = Array.isArray(jokersAutorises)
      ? [...new Set(
          jokersAutorises.filter(joker => jokersConnus.includes(joker))
        )]
      : [...jokersConnus];

    // Identifier les joueurs réellement connectés.
    const joueursConnectes = lobby.joueurs.filter(
      joueur => joueur.connecte === true && joueur.socketId
    );

    // Refuser le démarrage s'il reste moins de deux joueurs.
    if (joueursConnectes.length < 2) {
      socket.emit(
        'erreur_demarrage_quizz',
        'Il faut au moins deux joueurs connectés pour démarrer la partie.'
      );
      return;
    }

    const allQuestions = loadQuestions();
    const themesSelectionnes = Array.isArray(themes) ? themes : [];

    // Refuser de démarrer sans thème sélectionné.
    if (themesSelectionnes.length === 0) {
      socket.emit(
        'erreur_demarrage_quizz',
        'Sélectionne au moins un thème avant de démarrer.'
      );
      return;
    }

    // Ne conserver que les questions des thèmes sélectionnés.
    const filtered = allQuestions.filter(q =>
      themesSelectionnes.includes(q.theme)
    );

    // Refuser un démarrage si aucun thème ne correspond à la base.
    if (filtered.length === 0) {
      socket.emit(
        'erreur_demarrage_quizz',
        'Aucune question ne correspond aux thèmes sélectionnés.'
      );
      return;
    }

    // Enregistrer les durées configurées par le maître.
    lobby.dureeSaisie =
      Number.isInteger(Number(dureeSaisie)) &&
      Number(dureeSaisie) >= 1 &&
      Number(dureeSaisie) <= 300
        ? Number(dureeSaisie)
        : 40;

    lobby.dureeBonus =
      Number.isInteger(Number(dureeBonus)) &&
      Number(dureeBonus) >= 1 &&
      Number(dureeBonus) <= 300
        ? Number(dureeBonus)
        : 15;

    // Nettoyer et dédoublonner les identifiants de l'historique importé.
    // Conserver l'historique déjà accumulé et y ajouter les identifiants importés.
    const historiqueExistant = Array.isArray(lobby.historiqueQuestions)
      ? lobby.historiqueQuestions
      : [];

    const historiqueNettoye = Array.isArray(historiqueIds)
      ? historiqueIds
          .filter(id => typeof id === 'string' || typeof id === 'number')
          .map(id => String(id).trim())
          .filter(id => id !== '')
      : [];

    lobby.historiqueQuestions = [
      ...new Set([...historiqueExistant, ...historiqueNettoye])
    ];

    console.log(
      `Historique disponible pour le lobby ${code} : ` +
      `${lobby.historiqueQuestions.length} identifiant(s)`
    );

    // Mélange aléatoire de toutes les questions des thèmes choisis.
    function melangerQuestions(questions) {
      const resultat = [...questions];

      for (let i = resultat.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [resultat[i], resultat[j]] = [resultat[j], resultat[i]];
      }

      return resultat;
    }

    const questionsMelangees = melangerQuestions(filtered);
    const historiqueSet = new Set(lobby.historiqueQuestions);

    // Séparer les questions inédites des questions déjà présentes
    // dans l'historique, en respectant toujours les thèmes sélectionnés.
    const questionsInedites = questionsMelangees.filter(
      q => !historiqueSet.has(String(q.id))
    );

    const questionsDejaVues = questionsMelangees.filter(
      q => historiqueSet.has(String(q.id))
    );

    const nombreDemande = Number.isFinite(Number(nbQuestions))
      ? Math.max(1, Math.min(99, Math.floor(Number(nbQuestions))))
      : 10;

    let poolPrioritaire;

    // Si toutes les questions sont dans l'historique, on l'ignore
    // pour cette partie, mais on conserve les thèmes sélectionnés.
    if (questionsInedites.length === 0) {
      poolPrioritaire = questionsMelangees;
      console.log(
        `Historique ignoré pour le lobby ${code} : ` +
        `aucune question inédite dans les thèmes sélectionnés.`
      );
    } else {
      poolPrioritaire = questionsInedites;
    }

    // Commencer par les questions inédites (ou toutes les questions
    // si l'historique a dû être ignoré).
    const selected = poolPrioritaire.slice(0, nombreDemande);

    // Si nécessaire, compléter avec les questions déjà vues.
    if (
      selected.length < nombreDemande &&
      questionsInedites.length > 0
    ) {
      const dejaSelectionnees = new Set(selected.map(q => String(q.id)));

      for (const question of melangerQuestions(questionsDejaVues)) {
        if (selected.length >= nombreDemande) break;

        if (!dejaSelectionnees.has(String(question.id))) {
          selected.push(question);
          dejaSelectionnees.add(String(question.id));
        }
      }
    }

    // Si la base ne suffit toujours pas, répéter des questions
    // appartenant aux thèmes sélectionnés jusqu'au nombre demandé.
    while (selected.length < nombreDemande) {
      const questionAleatoire =
        questionsMelangees[
          Math.floor(Math.random() * questionsMelangees.length)
        ];

      selected.push(questionAleatoire);
    }

    // Ne conserver que les joueurs présents au lancement effectif.
    lobby.joueurs = joueursConnectes;

    // Actualiser la liste publique des joueurs auprès du maître.
    io.to(lobby.maitreId).emit(
      'players',
      joueursPourMaitre(lobby.joueurs)
    );

    // Verrouiller le démarrage après validation des paramètres.
    lobby.partieEnCours = true;

    // Réinitialiser les scores et les statistiques au lancement d'une nouvelle partie.
    lobby.scoresTotaux = {};
    lobby.scoresManche = {};
    lobby.scoresCategories = {};
    // Réinitialiser les jokers de tous les joueurs.
    lobby.joueurs.forEach(joueur => {
      joueur.jokersUtilises = [];
      joueur.jokerManche = null;
    });

    lobby.manche = creerEtatManche();
    lobby.scoresTotauxAvantManche = null;
    lobby.ordreJoueursAvantManche = null;

    lobby.joueurs.forEach(joueur => {
      lobby.scoresTotaux[joueur.joueurId] = 0;
    });

    lobby.questions = selected;
    lobby.questionIndex = 0;

    console.log(
      `Quiz ${code} démarré : ${selected.length} question(s), ` +
      `${questionsInedites.length} inédite(s) disponible(s).`
    );

    io.to(lobby.maitreId).emit('afficher_question', {
      question: selected[0],
      index: 0,
      total: selected.length,
      joueurs: lobby.joueurs.map(joueur => ({
        ...joueur,
        scoreTotal: lobby.scoresTotaux[joueur.joueurId] ?? 0
      })),
      themeImages: getThemeImages()
    });
  });


  // --- Ajout pour la saisie et envoi des réponses joueurs ---
  socket.on('demande_saisie_joueur', ({ code }) => {
    const lobby = lobbies[code];

    if (!lobby || lobby.maitreId !== socket.id) return;
    if (lobby.manche.phase !== 'attente') return;

    lobby.manche = creerEtatManche();

    // Chaque joueur peut choisir un nouveau joker pour cette manche.
    lobby.joueurs.forEach(joueur => {
      joueur.jokerManche = null;
    });

    const duree = lobby.dureeSaisie ?? 40;
    const debutSaisie = Date.now();

    lobby.manche.phase = 'saisie';
    lobby.manche.debutSaisie = debutSaisie;

    lobby.joueurs.forEach(j => {
      emettreAuJoueur(j, 'afficher_saisie_joueur', {
        code,
        duree,
        debutSaisie,
        theme: lobby.questions[lobby.questionIndex]?.theme || '',
        jokersAutorises: lobby.jokersAutorises,
        jokersUtilises: j.jokersUtilises || []
      });
    });

    io.to(lobby.maitreId).emit('debut_saisie', {
      duree,
      debutSaisie,
      joueurs: lobby.joueurs.map(j => ({
        pseudo: j.pseudo,
        avatar: j.avatar
      }))
    });

    lobby.manche.timer = setTimeout(() => {
      arreterSaisie(code, 'chrono');
    }, duree * 1000);
  });

    // --- Sélection et consommation d'un joker ---
  socket.on('selectionner_joker', ({ code, joker, cibleSocketId }) => {
    const lobby = lobbies[code];

    // Vérifier que la partie et la saisie sont toujours actives.
    if (!lobby || lobby.manche.phase !== 'saisie') return;

    // Vérifier que le joueur appartient bien à ce lobby.
    const joueur = lobby.joueurs.find(j => j.socketId === socket.id);
    if (!joueur) return;

    // Vérifier que le joker demandé existe.
    const jokersDisponibles = ['chaudFroid', 'podium', 'espion'];
    if (
      !jokersDisponibles.includes(joker) ||
      !(lobby.jokersAutorises || jokersDisponibles).includes(joker)
    ) return;

    // Pour Espion, vérifier que la cible est un autre joueur du lobby.
    let cibleEspion = null;

    if (joker === 'espion') {
      if (typeof cibleSocketId !== 'string') return;

      cibleEspion = lobby.joueurs.find(
        j => j.socketId === cibleSocketId
      );

      if (!cibleEspion || cibleEspion.socketId === socket.id) return;
    }

    // Garantir la présence des données.
    if (!Array.isArray(joueur.jokersUtilises)) {
      joueur.jokersUtilises = [];
    }

    // Un seul joker peut être sélectionné par manche.
    if (joueur.jokerManche !== null) return;

    // Un joker consommé ne peut pas être réutilisé pendant la partie.
    if (joueur.jokersUtilises.includes(joker)) return;

    // Enregistrer définitivement la sélection.
    joueur.jokerManche = joker;
    joueur.jokersUtilises.push(joker);

    // Mémoriser la cible choisie pour le joker Espion.
    if (joker === 'espion') {
      joueur.espionCibleManche = cibleEspion.joueurId;
    }

    // Le joker Chaud / froid impose de repartir de zéro.
    if (joker === 'chaudFroid') {
      delete lobby.manche.reponses[joueur.joueurId];
      lobby.manche.essaisChaudFroid[joueur.joueurId] = 0;

      // Actualiser le statut du joueur sur l'écran du maître.
      io.to(lobby.maitreId).emit('statut_reponse', {
        pseudo: joueur.pseudo,
        valide: false
      });
    }

    // Confirmer au téléphone que le joker a bien été sélectionné.
    io.to(socket.id).emit('joker_selectionne', {
      joker,
      jokersUtilises: joueur.jokersUtilises
    });

    // Si la cible possède déjà une réponse valide,
    // la transmettre immédiatement à l'Espion.
    if (joker === 'espion') {
      const reponseExistante = lobby.manche.reponses[cibleEspion.joueurId];

      if (reponseExistante && reponseExistante.valide) {
        notifierEspion(
          lobby,
          cibleEspion.joueurId,
          reponseExistante.reponse
        );
      }
    }
  });

  // --- Fournir la liste des cibles possibles pour le joker Espion ---
  socket.on('demander_cibles_espion', ({ code }) => {
    const lobby = lobbies[code];

    // Vérifier que le lobby existe et que le joueur en fait partie.
    if (!lobby) return;
    if (!(lobby.jokersAutorises || ['chaudFroid', 'podium', 'espion']).includes('espion')) {
      return;
    }

    const joueur = lobby.joueurs.find(j => j.socketId === socket.id);
    if (!joueur) return;

    // Renvoyer tous les autres joueurs de ce lobby uniquement.
    const cibles = lobby.joueurs
      .filter(j => j.connecte && j.socketId && j.socketId !== socket.id)
      .map(j => ({
        socketId: j.socketId,
        pseudo: j.pseudo,
        avatar: j.avatar
      }));

    socket.emit('liste_cibles_espion', cibles);
  });

  socket.on('envoi_reponse_joueur', ({ code, reponse }) => {

    const lobby = lobbies[code];

    if (
      !lobby ||
      !['saisie', 'resaisieBonus'].includes(lobby.manche.phase)
    ) return;

    const joueur = lobby.joueurs.find(j => j.socketId === socket.id);
    if (!joueur) return;

    const valide = joueurEstValide(reponse);

    // Pendant la phase bonus, seuls les joueurs Podium
    // et Espion peuvent envoyer une nouvelle réponse valide.
    if (lobby.manche.phase === 'resaisieBonus') {
      if (
        !['podium', 'espion'].includes(joueur.jokerManche) ||
        !valide
      ) {
        return;
      }

      // Remplacer la réponse précédente.
      lobby.manche.reponses[joueur.joueurId] = {
        reponse: String(reponse).trim(),
        valide: true
      };

      // Mettre à jour immédiatement les joueurs Espion
      // qui observent ce joueur.
      notifierEspion(
        lobby,
        joueur.joueurId,
        lobby.manche.reponses[joueur.joueurId].reponse
      );

      // Actualiser le statut de réponse sur l'écran du maître.
      io.to(lobby.maitreId).emit('statut_reponse', {
        pseudo: joueur.pseudo,
        valide: true
      });

      // Ne pas arrêter le chronomètre bonus prématurément.
      return;
    }

    // Traitement spécifique du joker Chaud / froid.
    if (joueur.jokerManche === 'chaudFroid') {

      // Une saisie invalide ne consomme aucun essai.
      if (!valide) return;

      const question = lobby.questions[lobby.questionIndex];
      if (!question) return;

      const valeurSaisie = convertirEnNombre(reponse);
      const valeurCorrecte = convertirEnNombre(question.reponse);

      if (valeurSaisie === null || valeurCorrecte === null) return;

      const essais = lobby.manche.essaisChaudFroid[joueur.joueurId] ?? 0;

      // Les deux premiers essais donnent un indice.
      if (essais < 2) {
        let indice;

        if (valeurSaisie < valeurCorrecte) {
          indice = 'plus';
        } else if (valeurSaisie > valeurCorrecte) {
          indice = 'moins';
        } else {
          indice = 'parfait';
        }

        lobby.manche.essaisChaudFroid[joueur.joueurId] = essais + 1;

        io.to(socket.id).emit('indice_chaud_froid', {
          indice,
          essaisRestants: 1 - essais
        });

        // Une réponse parfaite devient immédiatement définitive.
        if (indice === 'parfait') {
          lobby.manche.reponses[joueur.joueurId] = {
            reponse: String(reponse).trim(),
            valide: true
          };

          notifierEspion(
            lobby,
            joueur.joueurId,
            lobby.manche.reponses[joueur.joueurId].reponse
          );

          delete lobby.manche.reponsesEnAttenteChaudFroid[joueur.joueurId];

          io.to(lobby.maitreId).emit('statut_reponse', {
            pseudo: joueur.pseudo,
            valide: true
          });

          if (tousLesJoueursOntRepondu(lobby)) {
            arreterSaisie(code, 'tous_repondus');
          }

          return;
        }

        // Sinon, conserver uniquement le dernier essai valide.
        // Il ne sera comptabilisé que si le chronomètre expire.
        lobby.manche.reponsesEnAttenteChaudFroid[joueur.joueurId] =
          String(reponse).trim();

        return;
      }

      // Le troisième essai valide devient la réponse définitive.
      io.to(socket.id).emit('chaud_froid_reponse_finale');

      delete lobby.manche.reponsesEnAttenteChaudFroid[joueur.joueurId];
    }

    // Enregistrement normal de la réponse.
    lobby.manche.reponses[joueur.joueurId] = {
      reponse: String(reponse).trim(),
      valide
    };

    if (valide) {
      notifierEspion(
        lobby,
        joueur.joueurId,
        lobby.manche.reponses[joueur.joueurId].reponse
      );
    }

    io.to(lobby.maitreId).emit('statut_reponse', {
      pseudo: joueur.pseudo,
      valide
    });

    if (tousLesJoueursOntRepondu(lobby)) {
      arreterSaisie(code, 'tous_repondus');
    }
  });

  // --- Modification d'une réponse par le maître pendant la comparaison ---
  socket.on('modifier_reponse_maitre', ({ code, joueurId, reponse }) => {
    const lobby = lobbies[code];

    // Seul le maître peut modifier une réponse.
    if (!lobby || lobby.maitreId !== socket.id) return;

    // Les corrections sont interdites après la phase de comparaison.
    if (lobby.manche.phase !== 'comparaison') return;

    // Vérifier que le joueur ciblé existe.
    const joueur = lobby.joueurs.find(j => j.joueurId === joueurId);
    if (!joueur) return;

    // Seules les valeurs numériques sont acceptées.
    if (!joueurEstValide(reponse)) return;

    // Enregistrer la réponse corrigée comme valide.
    const reponseNormalisee = String(reponse).trim().replace(',', '.');

    lobby.manche.reponses[joueurId] = {
      reponse: reponseNormalisee,
      valide: true
    };

    // Confirmer au maître la valeur réellement enregistrée.
    socket.emit('reponse_maitre_modifiee', {
      joueurId,
      reponse: reponseNormalisee
    });
  });

  socket.on('reveler_reponse', ({ code }) => {
    const lobby = lobbies[code];

    if (!lobby || lobby.maitreId !== socket.id) return;
    if (lobby.manche.phase !== 'comparaison') return;

    const question = lobby.questions[lobby.questionIndex];
    if (!question) return;

    // Mémoriser le classement avant l'ajout des nouveaux scores.
    const anciensRangs = new Map(
      lobby.joueurs.map((joueur, index) => [
        joueur.joueurId,
        index
      ])
    );

    // Conserver les scores et l'ordre avant cette manche
    // pour pouvoir annuler proprement la question.
    lobby.scoresTotauxAvantManche = {
      ...lobby.scoresTotaux
    };

    lobby.ordreJoueursAvantManche = lobby.joueurs.map(joueur => joueur.joueurId);

    // Calculer les scores de la manche.
    lobby.scoresManche = calculerScoresManche(
      lobby,
      question.reponse
    );

    // Ajouter les scores de manche aux scores totaux
    // et synchroniser l'avatar sur le téléphone.
    lobby.joueurs.forEach(joueur => {
      const scoreManche =
        lobby.scoresManche[joueur.joueurId] ?? 0;

      lobby.scoresTotaux[joueur.joueurId] =
        (lobby.scoresTotaux[joueur.joueurId] ?? 0)
        + scoreManche;

      const etatAvatar = scoreManche > 0
        ? 'content'
        : scoreManche < 0
          ? 'decu'
          : 'normal';

      emettreAuJoueur(
        joueur,
        'changer_etat_avatar_joueur',
        { etat: etatAvatar }
      );
    });

    // Trier les joueurs du score total le plus élevé au plus faible.
    lobby.joueurs.sort((a, b) => {
      const scoreA = lobby.scoresTotaux[a.joueurId] ?? 0;
      const scoreB = lobby.scoresTotaux[b.joueurId] ?? 0;
      return scoreB - scoreA;
    });

    // Préparer les scores et les flèches à afficher.
    const classement = lobby.joueurs.map((joueur, nouvelIndex) => {
      const ancienIndex = anciensRangs.get(joueur.joueurId);

      let evolution = '→';

      if (ancienIndex !== undefined) {
        if (nouvelIndex < ancienIndex) {
          evolution = '↑';
        } else if (nouvelIndex > ancienIndex) {
          evolution = '↓';
        }
      }

      const reponseJoueur = lobby.manche.reponses[joueur.joueurId];

      const valeurJoueur = reponseJoueur && reponseJoueur.valide
        ? convertirEnNombre(reponseJoueur.reponse)
        : null;

      const valeurCorrecte = convertirEnNombre(question.reponse);

      const toutPile = valeurJoueur !== null &&
        Math.abs(valeurJoueur - valeurCorrecte) < 1e-9;

      return {
        pseudo: joueur.pseudo,
        scoreManche: lobby.scoresManche[joueur.joueurId] ?? 0,
        scoreTotal: lobby.scoresTotaux[joueur.joueurId] ?? 0,
        evolution,
        toutPile,
        joker: joueur.jokerManche
      };
    });

    // Changer la phase empêche un second clic de compter les points
    // une deuxième fois pour cette même manche.
    lobby.manche.phase = 'revelation';

    io.to(lobby.maitreId).emit('afficher_revelation', {
      reponse: question.reponse,
      complement: question.complement,
      classement
    });
  });

  socket.on('question_suivante', ({ code }) => {
    const lobby = lobbies[code];

    // Seul le maître peut passer à la question suivante.
    if (!lobby || lobby.maitreId !== socket.id) return;

    // Autoriser le passage uniquement après révélation ou annulation.
    if (
      lobby.manche.phase !== 'revelation' &&
      lobby.manche.phase !== 'annulee'
    ) {
      return;
    }

    // Enregistrer la question parcourue au clic sur Suivant.
    // Cette étape s'applique après une révélation ou une annulation.
    const questionActuelle = lobby.questions[lobby.questionIndex];

    if (questionActuelle && questionActuelle.id !== undefined &&
        questionActuelle.id !== null) {
      const idQuestion = String(questionActuelle.id).trim();

      if (
        idQuestion !== '' &&
        !lobby.historiqueQuestions.includes(idQuestion)
      ) {
        lobby.historiqueQuestions.push(idQuestion);

        console.log(
          `Historique : question ${idQuestion} enregistrée pour le lobby ${code}`
        );
      }
    }

    // Ajouter les statistiques uniquement si la question
    // a été révélée et n'a pas été annulée.
    if (lobby.manche.phase === 'revelation' && questionActuelle) {
      const theme = String(questionActuelle.theme || '').trim();

      if (theme !== '') {
        if (!lobby.scoresCategories[theme]) {
          lobby.scoresCategories[theme] = {
            nombreQuestions: 0,
            sommesScores: {}
          };
        }

        const stats = lobby.scoresCategories[theme];
        stats.nombreQuestions++;

        lobby.joueurs.forEach(joueur => {
          const joueurId = joueur.joueurId;
          const score = lobby.scoresManche[joueurId] ?? 0;

          stats.sommesScores[joueurId] =
            (stats.sommesScores[joueurId] ?? 0) + score;
        });
      }
    }

    const prochainIndex = lobby.questionIndex + 1;

    // Toutes les questions ont été jouées.
    if (prochainIndex >= lobby.questions.length) {
      lobby.manche.phase = 'termine';

      const resultatsPartie = construireResultatsPartie(lobby);

      // Synchroniser les avatars des téléphones avec le classement final.
      resultatsPartie.joueurs.forEach(joueurResultat => {
        const etatAvatar = joueurResultat.rang === 1
          ? 'content'
          : joueurResultat.rang === 2 || joueurResultat.rang === 3
            ? 'normal'
            : 'decu';

        emettreAuJoueur(
          joueurResultat,
          'changer_etat_avatar_joueur',
          { etat: etatAvatar }
        );
      });

      io.to(lobby.maitreId).emit('quizz_termine', {
        historiqueIds: lobby.historiqueQuestions,
        resultatsPartie
      });
      return;
    }

    // Préparer la prochaine question sans toucher aux scores totaux.
    lobby.questionIndex = prochainIndex;
    lobby.scoresManche = {};
    lobby.manche = creerEtatManche();

    // Réinitialiser les avatars des téléphones pour la nouvelle question.
    lobby.joueurs.forEach(joueur => {
      emettreAuJoueur(
        joueur,
        'changer_etat_avatar_joueur',
        { etat: 'normal' }
      );
    });

    const joueurs = lobby.joueurs.map(joueur => ({
      ...joueur,
      scoreTotal: lobby.scoresTotaux[joueur.joueurId] ?? 0
    }));

    io.to(lobby.maitreId).emit('afficher_question', {
      question: lobby.questions[lobby.questionIndex],
      index: lobby.questionIndex,
      total: lobby.questions.length,
      joueurs,
      themeImages: getThemeImages()
    });
  });

  socket.on('annuler_question', ({ code }) => {
    const lobby = lobbies[code];

    // Seul le maître peut annuler une question révélée.
    if (!lobby || lobby.maitreId !== socket.id) return;
    if (lobby.manche.phase !== 'revelation') return;
    if (!lobby.scoresTotauxAvantManche) return;
    if (!lobby.ordreJoueursAvantManche) return;

    // Restaurer les scores d'avant la question.
    lobby.scoresTotaux = {
      ...lobby.scoresTotauxAvantManche
    };

    // Restaurer l'ordre exact d'avant la révélation.
    const ordreAvant = new Map(
      lobby.ordreJoueursAvantManche.map(
        (joueurId, index) => [joueurId, index]
      )
    );

    lobby.joueurs.sort((a, b) =>
      (ordreAvant.get(a.joueurId) ?? Infinity) -
      (ordreAvant.get(b.joueurId) ?? Infinity)
    );

    // Annuler les scores de cette manche.
    lobby.joueurs.forEach(joueur => {
      lobby.scoresManche[joueur.joueurId] = 0;
    });

    // Empêcher une seconde révélation de cette manche.
    lobby.manche.phase = 'annulee';

    // Remettre les avatars des téléphones à l'état normal.
    lobby.joueurs.forEach(joueur => {
      emettreAuJoueur(
        joueur,
        'changer_etat_avatar_joueur',
        { etat: 'normal' }
      );
    });

    const classement = lobby.joueurs.map(joueur => ({
      pseudo: joueur.pseudo,
      scoreManche: 0,
      scoreTotal: lobby.scoresTotaux[joueur.joueurId] ?? 0
    }));

    io.to(lobby.maitreId).emit('question_annulee', {
      classement
    });
  });

  socket.on('reset_affichage_joueur', ({ code }) => {
    const lobby = lobbies[code];

    // Seul le maître peut réinitialiser l'affichage des joueurs.
    if (!lobby || lobby.maitreId !== socket.id) return;

    lobby.joueurs.forEach(j => {
      emettreAuJoueur(j, 'reset_affichage_joueur');
    });
  });

});

const PORT = process.env.PORT || 3000;
http.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});