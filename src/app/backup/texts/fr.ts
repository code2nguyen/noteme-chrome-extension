import type { backupEn } from './en';
import type { Translation } from '../../i18n/messages/types';
import { numberText } from '../../i18n/language';

const number = (count: number) => numberText('fr', count);

const plural = (count: number, one: string, many: string) => `${number(count)} ${count < 2 ? one : many}`;

export const backupFr: Translation<typeof backupEn> = {
  'backup.title': 'Sauvegarde',
  'backup.about':
    'Le fichier contient vos notes de toutes sortes, archivées comprises, avec leurs images, ainsi que votre agenda, vos espaces de travail et vos réglages. Il n’est pas chiffré : qui l’a peut lire vos notes.',
  'backup.save': 'Enregistrer une sauvegarde',
  'backup.save.description': 'Tout ce que vous avez fait dans Noteme, en un fichier',
  'backup.save.action': 'Enregistrer',
  'backup.saved': (what) => `La sauvegarde est dans vos téléchargements, avec ${what}.`,
  'backup.saved.empty': 'La sauvegarde est dans vos téléchargements. Elle ne contient encore aucune note.',
  'backup.saved.missing': (count) =>
    count < 2
      ? `${number(count)} image n’y est pas : elle est sur un autre ordinateur.`
      : `${number(count)} images n’y sont pas : elles sont sur un autre ordinateur.`,
  'backup.save.failed': 'La sauvegarde n’a pas pu être faite. Rien n’a changé dans vos notes : réessayez.',
  'backup.restore': 'Restaurer une sauvegarde',
  'backup.restore.description': 'Ajoute ce qui manque ici, ne supprime rien',
  'backup.restore.choose': 'Choisir un fichier',
  'backup.reading': 'Lecture du fichier…',
  'backup.restoring': 'Restauration…',
  'backup.notes': (count) => plural(count, 'note', 'notes'),
  'backup.papers': (count) => plural(count, 'feuille', 'feuilles'),
  'backup.pictures': (count) => plural(count, 'image', 'images'),
  'backup.plans': (count) => plural(count, 'événement', 'événements'),
  'backup.workspaces': (count) => plural(count, 'espace de travail', 'espaces de travail'),
  'backup.others': (count) => plural(count, 'événement ou espace de travail', 'événements ou espaces de travail'),
  'backup.file': (date) => `Sauvegarde du ${date}`,
  'backup.file.holds': (what) => `Le fichier contient ${what}.`,
  'backup.file.empty': 'Il n’y a rien dans ce fichier.',
  'backup.file.older': (count) =>
    count < 2
      ? `${number(count)} de ses notes est d’une sorte que Noteme n’affiche plus. Elle est gardée quand même.`
      : `${number(count)} de ses notes sont d’une sorte que Noteme n’affiche plus. Elles sont gardées quand même.`,
  'backup.file.damaged': (count) =>
    count < 2
      ? 'Une partie du fichier est abîmée et sera laissée de côté.'
      : `${number(count)} parties du fichier sont abîmées et seront laissées de côté.`,
  'backup.file.cut': 'Le fichier est incomplet : seul ce qui précède la coupure peut être restauré.',
  'backup.will.add': (what) => `Seront ajoutés : ${what}.`,
  'backup.will.older': (count) =>
    count < 2
      ? `${number(count)} note d’une sorte que Noteme n’affiche plus sera gardée aussi.`
      : `${number(count)} notes d’une sorte que Noteme n’affiche plus seront gardées aussi.`,
  'backup.will.workspaces': (count) =>
    count < 2
      ? `${number(count)} espace de travail prendra son nom, son icône et sa couleur plus récents.`
      : `${number(count)} espaces de travail prendront leur nom, leur icône et leur couleur plus récents.`,
  'backup.older': 'Garder aussi les versions plus anciennes',
  'backup.older.description': 'Elles vont dans les Archives. Vos notes restent comme elles sont.',
  'backup.will.update': (count) =>
    count < 2
      ? `${number(count)} note d’ici prendra sa version plus récente du fichier.`
      : `${number(count)} notes d’ici prendront leur version plus récente du fichier.`,
  'backup.will.archive': (count) =>
    count < 2
      ? `${number(count)} note diffère ici et dans le fichier : la version la plus récente reste la note, l’autre va dans les Archives.`
      : `${number(count)} notes diffèrent ici et dans le fichier : la version la plus récente reste la note, l’autre va dans les Archives.`,
  'backup.will.keep': (count) =>
    count < 2
      ? `${number(count)} note est plus récente ici et reste comme elle est.`
      : `${number(count)} notes sont plus récentes ici et restent comme elles sont.`,
  'backup.will.same': (count) =>
    count < 2 ? `${number(count)} note est déjà ici.` : `${number(count)} notes sont déjà ici.`,
  'backup.will.settings': 'Vos réglages reviendront aussi.',
  'backup.will.nothing': 'Rien à restaurer : tout est déjà ici.',
  'backup.confirm': 'Restaurer',
  'backup.close': 'Fermer',
  'backup.restored': (what) => `Restauré : ${what}.`,
  'backup.restored.done': 'La sauvegarde est restaurée.',
  'backup.restored.archived': (count) =>
    count < 2
      ? `${number(count)} autre version d’une note est dans les Archives.`
      : `${number(count)} autres versions de notes sont dans les Archives.`,
  'backup.unsaved': 'Tout n’a pas été restauré',
  'backup.unsaved.what': (what) => `N’ont pas pu être enregistrés : ${what}.`,
  'backup.unsaved.full': 'Il n’y a plus de place sur cet ordinateur.',
  'backup.unsaved.again':
    'Vos notes d’ici sont intactes. Vous pouvez restaurer le même fichier de nouveau : ce qui est déjà revenu n’est pas ajouté deux fois.',
  'backup.refused': 'Ce fichier ne peut pas être restauré',
  'backup.refused.unknown': 'Ce n’est pas une sauvegarde de Noteme, ou il est trop abîmé pour être lu.',
  'backup.refused.newer': 'Une version plus récente de Noteme l’a fait. Mettez Noteme à jour, puis réessayez.',
  'backup.refused.size': 'Il est trop gros pour être lu ici.',
  'backup.refused.other': 'Il n’a pas pu être lu. Rien n’a changé dans vos notes : réessayez.',
  'drive.title': 'Google Drive',
  'drive.connect': 'Connecter',
  'drive.connecting': 'En attente de votre réponse dans la fenêtre de Google…',
  'drive.connect.about':
    'Enregistrez une sauvegarde dans votre propre Google Drive, ou gardez les mêmes notes sur tous vos ordinateurs.',
  'drive.access': 'Noteme n’y voit que ce qu’il y enregistre, aucun de vos autres fichiers.',
  'drive.disconnect': 'Déconnecter',
  'drive.disconnected': 'Cet ordinateur est déconnecté de Google Drive. Vos sauvegardes y sont toujours.',
  'drive.save': 'Enregistrer dans Google Drive',
  'drive.save.never': 'Pas encore enregistré depuis cet ordinateur',
  'drive.save.last': (date) => `Dernier enregistrement : ${date}`,
  'drive.saved': (what) => `La sauvegarde est dans votre Google Drive, avec ${what}.`,
  'drive.saved.empty': 'La sauvegarde est dans votre Google Drive. Elle ne contient encore aucune note.',
  'drive.saved.kept': 'Elle contient bien moins que la dernière, qui y est toujours aussi.',
  'drive.restore': 'Restaurer depuis Google Drive',
  'drive.restore.action': 'Restaurer',
  'drive.looking': 'Recherche dans votre Google Drive…',
  'drive.none': 'Il n’y a pas encore de sauvegarde de Noteme dans votre Google Drive.',
  'drive.choose': 'Quelle sauvegarde ?',
  'drive.here': 'cet ordinateur',
  'sync.switch': 'Synchroniser vos ordinateurs',
  'sync.description':
    'Les mêmes notes, images, événements et espaces de travail sur chacun, peu après une modification',
  'sync.about':
    'Activez la synchronisation sur chacun de vos ordinateurs. Elle remplace celle de votre profil Chrome, qu’elle y désactive. Ce que vous supprimez sur l’un est supprimé aussi sur les autres, sauf si vous l’y avez modifié entre-temps. Quand une note est modifiée sur deux d’entre eux, la version la plus récente reste et l’autre va dans les Archives. Vos réglages n’en font pas partie. Ce qui est dans votre Google Drive n’est pas chiffré.',
  'sync.running': 'Synchronisation…',
  'sync.last': (date) => `Dernière synchronisation : ${date}`,
  'sync.never': 'Pas encore synchronisé',
  'sync.now': 'Synchroniser',
  'sync.connect': 'Reconnecter',
  'sync.failed': 'Vos ordinateurs ne sont pas synchronisés',
  'sync.failed.refused': 'Google ne laisse plus entrer Noteme sur cet ordinateur. Reconnectez-vous pour continuer.',
  'sync.failed.offline': 'Il n’y a pas de connexion. Noteme réessaie tout seul.',
  'sync.failed.full': 'Il n’y a plus de place dans votre Google Drive. Faites-en, et Noteme réessaie tout seul.',
  'sync.failed.unsupported':
    'Ce navigateur ne permet pas à Noteme de se connecter à Google. Enregistrez plutôt un fichier de sauvegarde.',
  'sync.failed.other': 'Google n’a pas répondu comme prévu. Noteme réessaie tout seul.',
  'sync.newer': 'Mettez Noteme à jour sur cet ordinateur',
  'sync.failed.newer':
    'Un autre ordinateur a un Noteme plus récent, et ce qu’il enregistre ne peut pas encore être lu ici. Le reste est synchronisé.',
  'sync.many': 'Avez-vous supprimé ces notes ?',
  'sync.many.text': (count) =>
    `${count > 0 ? (count < 2 ? `${number(count)} note a disparu` : `${number(count)} notes ont disparu`) : 'Beaucoup de notes ont disparu'} de cet ordinateur. Rien n’est synchronisé tant que vous n’avez pas répondu.`,
  'sync.many.delete': 'Les supprimer aussi sur les autres',
  'sync.many.keep': 'Les faire revenir',
  'drive.failed': 'Cela n’a pas marché avec Google Drive',
  'drive.failed.refused': 'Noteme n’a pas reçu l’accès. Vous pouvez réessayer quand vous voulez.',
  'drive.failed.offline': 'Il n’y a pas de connexion. Réessayez une fois en ligne.',
  'drive.failed.full': 'Il n’y a plus de place dans votre Google Drive.',
  'drive.failed.gone': 'Cette sauvegarde n’y est plus.',
  'drive.failed.unsupported':
    'Ce navigateur ne permet pas à Noteme de se connecter à Google. Enregistrez plutôt un fichier de sauvegarde.',
  'drive.failed.other': 'Google n’a pas répondu comme prévu. Rien n’a changé dans vos notes : réessayez plus tard.',
};
