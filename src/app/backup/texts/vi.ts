import type { backupEn } from './en';
import type { Translation } from '../../i18n/messages/types';
import { numberText } from '../../i18n/language';

const number = (count: number) => numberText('vi', count);

export const backupVi: Translation<typeof backupEn> = {
  'backup.title': 'Sao lưu',
  'backup.about':
    'Tệp chứa mọi loại ghi chú của bạn, cả ghi chú đã lưu trữ, cùng hình ảnh, kế hoạch, không gian làm việc và cài đặt. Tệp không được mã hóa: ai có tệp đều đọc được ghi chú của bạn.',
  'backup.save': 'Lưu bản sao lưu',
  'backup.save.description': 'Mọi thứ bạn đã tạo trong Noteme, trong một tệp',
  'backup.save.action': 'Lưu',
  'backup.saved': (what) => `Bản sao lưu nằm trong mục tải xuống, gồm ${what}.`,
  'backup.saved.empty': 'Bản sao lưu nằm trong mục tải xuống. Chưa có ghi chú nào trong đó.',
  'backup.saved.missing': (count) => `${number(count)} hình ảnh không có trong đó vì đang ở máy tính khác.`,
  'backup.save.failed': 'Không tạo được bản sao lưu. Ghi chú của bạn không thay đổi: hãy thử lại.',
  'backup.restore': 'Khôi phục từ bản sao lưu',
  'backup.restore.description': 'Thêm những gì còn thiếu ở đây, không xóa gì',
  'backup.restore.choose': 'Chọn tệp',
  'backup.reading': 'Đang đọc tệp…',
  'backup.restoring': 'Đang khôi phục…',
  'backup.notes': (count) => `${number(count)} ghi chú`,
  'backup.papers': (count) => `${number(count)} giấy`,
  'backup.pictures': (count) => `${number(count)} hình ảnh`,
  'backup.plans': (count) => `${number(count)} kế hoạch`,
  'backup.workspaces': (count) => `${number(count)} không gian làm việc`,
  'backup.others': (count) => `${number(count)} kế hoạch hoặc không gian làm việc`,
  'backup.file': (date) => `Bản sao lưu ${date}`,
  'backup.file.holds': (what) => `Tệp có ${what}.`,
  'backup.file.empty': 'Không có gì trong tệp này.',
  'backup.file.older': (count) =>
    `${number(count)} ghi chú trong đó thuộc loại Noteme không còn hiển thị. Chúng vẫn được giữ.`,
  'backup.file.damaged': (count) => `${number(count)} phần của tệp bị hỏng và được bỏ qua.`,
  'backup.file.cut': 'Tệp không đầy đủ: chỉ khôi phục được phần trước chỗ bị cắt.',
  'backup.will.add': (what) => `Sẽ thêm: ${what}.`,
  'backup.will.older': (count) => `${number(count)} ghi chú thuộc loại Noteme không còn hiển thị cũng sẽ được giữ.`,
  'backup.will.workspaces': (count) => `${number(count)} không gian làm việc sẽ nhận tên, biểu tượng và màu mới hơn.`,
  'backup.older': 'Giữ cả các phiên bản cũ hơn',
  'backup.older.description': 'Chúng vào Lưu trữ. Ghi chú của bạn vẫn giữ nguyên.',
  'backup.will.update': (count) => `${number(count)} ghi chú ở đây sẽ nhận phiên bản mới hơn từ tệp.`,
  'backup.will.archive': (count) =>
    `${number(count)} ghi chú ở đây và trong tệp khác nhau: phiên bản mới hơn được giữ làm ghi chú, phiên bản kia vào Lưu trữ.`,
  'backup.will.keep': (count) => `${number(count)} ghi chú ở đây mới hơn và được giữ nguyên.`,
  'backup.will.same': (count) => `${number(count)} ghi chú đã có ở đây.`,
  'backup.will.settings': 'Cài đặt của bạn cũng sẽ trở lại.',
  'backup.will.nothing': 'Không có gì để khôi phục: tất cả đã có ở đây.',
  'backup.confirm': 'Khôi phục',
  'backup.close': 'Đóng',
  'backup.restored': (what) => `Đã khôi phục: ${what}.`,
  'backup.restored.done': 'Đã khôi phục bản sao lưu.',
  'backup.restored.archived': (count) => `${number(count)} phiên bản khác của ghi chú nằm trong Lưu trữ.`,
  'backup.unsaved': 'Chưa khôi phục được tất cả',
  'backup.unsaved.what': (what) => `Không lưu được: ${what}.`,
  'backup.unsaved.full': 'Máy tính này đã hết chỗ.',
  'backup.unsaved.again':
    'Ghi chú của bạn ở đây vẫn nguyên vẹn. Bạn có thể khôi phục lại cùng tệp này: những gì đã trở lại không bị thêm hai lần.',
  'backup.refused': 'Không thể khôi phục tệp này',
  'backup.refused.unknown': 'Đây không phải là bản sao lưu của Noteme, hoặc tệp hỏng quá nặng nên không đọc được.',
  'backup.refused.newer': 'Một phiên bản Noteme mới hơn đã tạo tệp này. Hãy cập nhật Noteme rồi thử lại.',
  'backup.refused.size': 'Tệp quá lớn nên không đọc được ở đây.',
  'backup.refused.other': 'Không đọc được tệp. Ghi chú của bạn không thay đổi: hãy thử lại.',
};
