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
};
