import type { Language } from '../i18n/language';
import type { NewsId } from './news';

/** A feature as the panel tells it: a title and a line, then each step of its tour as [heading, text]. */
export interface NewsText {
  title: string;
  text: string;
  steps: readonly (readonly [heading: string, text: string])[];
}

/**
 * The words of each feature of news.ts, for the people who use Noteme: what they can do now, in a line. A feature
 * without its three languages does not compile.
 */
export const NEWS_TEXTS: Record<NewsId, Record<Language, NewsText>> = {
  'save-shortcut': {
    en: {
      title: 'Ctrl+S saves your notes',
      text: 'Noteme saves as you write. To be sure, press Ctrl+S (⌘S on a Mac): everything is saved at once, and a message says so.',
      steps: [],
    },
    fr: {
      title: 'Ctrl+S enregistre vos notes',
      text: 'Noteme enregistre pendant que vous écrivez. Pour en être sûr, appuyez sur Ctrl+S (⌘S sur Mac) : tout est enregistré aussitôt, et un message le confirme.',
      steps: [],
    },
    vi: {
      title: 'Ctrl+S để lưu ghi chú',
      text: 'Noteme tự lưu khi bạn viết. Để chắc chắn, nhấn Ctrl+S (⌘S trên Mac): mọi thứ được lưu ngay và có thông báo xác nhận.',
      steps: [],
    },
  },
  'save-from-page': {
    en: {
      title: 'Save from any web page',
      text: 'Right-click a page, a link or selected text, then choose “Save to Noteme”. The note goes first on your board, with the page’s address.',
      steps: [],
    },
    fr: {
      title: 'Enregistrez depuis n’importe quelle page web',
      text: 'Faites un clic droit sur une page, un lien ou du texte sélectionné, puis choisissez « Enregistrer dans Noteme ». La note arrive en premier sur votre tableau, avec l’adresse de la page.',
      steps: [],
    },
    vi: {
      title: 'Lưu từ mọi trang web',
      text: 'Nhấp chuột phải vào trang, liên kết hoặc đoạn văn bản đã chọn, rồi chọn “Lưu vào Noteme”. Ghi chú nằm đầu tiên trên bảng, kèm địa chỉ của trang.',
      steps: [],
    },
  },
  'google-drive': {
    en: {
      title: 'The same notes on all your computers',
      text: 'Connect your Google Drive to keep your notes, pictures and plans in sync, or to save a backup there.',
      steps: [
        [
          'Google Drive is in Settings',
          'Open Settings from here, then scroll down to Backup and Google Drive. Noteme sees none of your other files.',
        ],
      ],
    },
    fr: {
      title: 'Les mêmes notes sur tous vos ordinateurs',
      text: 'Connectez votre Google Drive pour synchroniser vos notes, images et événements, ou pour y enregistrer une sauvegarde.',
      steps: [
        [
          'Google Drive est dans les Réglages',
          'Ouvrez les Réglages depuis ici, puis descendez jusqu’à Sauvegarde et Google Drive. Noteme ne voit aucun de vos autres fichiers.',
        ],
      ],
    },
    vi: {
      title: 'Cùng ghi chú trên mọi máy tính',
      text: 'Kết nối Google Drive để đồng bộ ghi chú, hình ảnh và kế hoạch, hoặc để lưu bản sao lưu ở đó.',
      steps: [
        [
          'Google Drive nằm trong Cài đặt',
          'Mở Cài đặt từ đây, rồi cuộn xuống phần Sao lưu và Google Drive. Noteme không thấy tệp nào khác của bạn.',
        ],
      ],
    },
  },
  'backup-file': {
    en: {
      title: 'A backup of everything',
      text: 'Save all your notes and their pictures in one file, and restore from it here or on another computer.',
      steps: [
        [
          'Backup is in Settings',
          'Open Settings from here, then scroll down to Backup. Restoring a file deletes nothing.',
        ],
      ],
    },
    fr: {
      title: 'Une sauvegarde de tout',
      text: 'Enregistrez toutes vos notes et leurs images dans un fichier, et restaurez-les ici ou sur un autre ordinateur.',
      steps: [
        [
          'La sauvegarde est dans les Réglages',
          'Ouvrez les Réglages depuis ici, puis descendez jusqu’à Sauvegarde. Restaurer un fichier ne supprime rien.',
        ],
      ],
    },
    vi: {
      title: 'Sao lưu mọi thứ',
      text: 'Lưu tất cả ghi chú và hình ảnh vào một tệp, rồi khôi phục tại đây hoặc trên máy tính khác.',
      steps: [
        [
          'Sao lưu nằm trong Cài đặt',
          'Mở Cài đặt từ đây, rồi cuộn xuống phần Sao lưu. Khôi phục một tệp không xóa gì cả.',
        ],
      ],
    },
  },
  'undo-bell': {
    en: {
      title: 'Undo from the bell',
      text: 'Deleted a note by mistake? The bell above your notes can bring it back, for a minute.',
      steps: [
        ['Messages show here', 'When you delete a note, a short message comes out under this bell.'],
        ['Undo, for a minute', 'Click the bell, then Undo next to the message: your note is back.'],
      ],
    },
    fr: {
      title: 'Annuler depuis la cloche',
      text: 'Une note supprimée par erreur ? Pendant une minute, la cloche au-dessus de vos notes peut la rétablir.',
      steps: [
        ['Les messages s’affichent ici', 'Quand vous supprimez une note, un court message sort sous cette cloche.'],
        [
          'Annuler, pendant une minute',
          'Cliquez sur la cloche, puis sur Annuler à côté du message : votre note est de retour.',
        ],
      ],
    },
    vi: {
      title: 'Hoàn tác từ chuông',
      text: 'Lỡ xóa một ghi chú? Trong một phút, chuông phía trên các ghi chú có thể khôi phục nó.',
      steps: [
        ['Thông báo hiện ở đây', 'Khi bạn xóa một ghi chú, một thông báo ngắn hiện ra dưới chuông này.'],
        ['Hoàn tác trong một phút', 'Nhấp vào chuông, rồi Hoàn tác bên cạnh thông báo: ghi chú sẽ trở lại.'],
      ],
    },
  },
  'more-menu': {
    en: {
      title: 'One tidy row above your notes',
      text: 'In a narrow window, the buttons without room move into a More menu.',
      steps: [
        [
          'More, when space is short',
          'In a narrow window, a ••• button at this end of the row holds the rest: Settings, tags, Plan, the Archive.',
        ],
      ],
    },
    fr: {
      title: 'Une seule rangée au-dessus de vos notes',
      text: 'Dans une fenêtre étroite, les boutons sans place passent dans un menu Plus.',
      steps: [
        [
          'Plus, quand la place manque',
          'Dans une fenêtre étroite, un bouton ••• à ce bout de la rangée réunit le reste : Réglages, étiquettes, Agenda, Archives.',
        ],
      ],
    },
    vi: {
      title: 'Một hàng gọn gàng phía trên ghi chú',
      text: 'Khi cửa sổ hẹp, các nút không đủ chỗ sẽ chuyển vào menu Thêm.',
      steps: [
        [
          'Thêm, khi thiếu chỗ',
          'Khi cửa sổ hẹp, nút ••• ở cuối hàng này chứa phần còn lại: Cài đặt, tags, Kế hoạch, Lưu trữ.',
        ],
      ],
    },
  },
};
