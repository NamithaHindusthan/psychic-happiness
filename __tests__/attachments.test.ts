import {
  cleanFileName,
  formatBytes,
  MAX_ATTACHMENT_BYTES,
  storagePathFor,
  validateAttachment,
} from '@/features/tasks/attachments';

describe('attachments', () => {
  it('accepts allowed files up to 10 MB and rejects the rest', () => {
    expect(validateAttachment({ name: 'a.pdf', size: 1000, mimeType: 'application/pdf' })).toBeNull();
    expect(validateAttachment({ name: 'a.png', size: MAX_ATTACHMENT_BYTES, mimeType: 'image/png' })).toBeNull();
    expect(validateAttachment({ name: 'big.pdf', size: MAX_ATTACHMENT_BYTES + 1, mimeType: 'application/pdf' })).toMatch(/10 MB/);
    expect(validateAttachment({ name: 'x.exe', size: 10, mimeType: 'application/x-msdownload' })).toMatch(/Only images/);
    expect(validateAttachment({ name: 'x.pdf', size: 0, mimeType: 'application/pdf' })).toMatch(/empty/);
    expect(validateAttachment({ name: 'x', size: 5, mimeType: null })).toMatch(/Only images/);
  });
  it('cleans names and builds a path inside the task folder', () => {
    expect(cleanFileName('../../etc/pass wd.pdf')).toBe('pass wd.pdf');
    expect(cleanFileName('ré sumé?.pdf')).toBe('r_ sum_.pdf');
    expect(cleanFileName('   ')).toBe('file');
    expect(storagePathFor('task-1', 'My File.pdf', 'abc')).toBe('task-1/abc-My_File.pdf');
  });
  it('formats sizes', () => {
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
