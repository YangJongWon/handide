// handide mobile layer. Injected by the proxy into the real VS Code web UI.
//
// A full-screen code editor with everything else one gesture away:
//
//   ┌ editor (VS Code), full screen ─────────────┐
//   │                                       (◉)  │  floating button (draggable) → menu sheet
//   ├─ terminal: bottom drawer (VS Code panel) ──┤  grab bar: swipe down / ⌄ closes
//   └─ accessory keys, only while typing ────────┘
//   Files = left drawer (menu, or swipe from the left edge).
//   AI = right drawer (menu, or swipe from the right edge): VS Code's secondary side bar.
//   There are no other screens: the code is the only "tab".
//
// It never touches VS Code internals. It talks to VS Code through
//  - the command bridge (proxy ↔ companion extension): official commands with
//    arguments, e.g. vscode.open / vscode.openFolder / handide.view,
//  - key chords bound by the companion extension (fallback when the bridge is down),
//  - the DOM only to read layout state (selectors.json) and to insert text.
const BASE = '/__handide/';
import { notificationReport } from './notification-export.js';
import { parseFileLink, fileLinkFromEvent } from './file-links.js';

// ---------------------------------------------------------------- i18n
//
// The layer's own strings. English is the default; the gear in the menu sheet picks
// another language and remembers it. (VS Code's own display language is a separate
// thing: Command Palette → Configure Display Language.)
const LANGS = { en: 'English', ko: '한국어', ja: '日本語', zh: '中文' };
const STRINGS = {
	en: {
		'startup.loading': 'Opening your workspace…',
		'key.input': 'A',
		'menu.editor': 'Code',
		'menu.files': 'Files',
		'menu.terminal': 'Terminal',
		'menu.ai': 'AI · Extensions',
		'menu.extensions': 'Extensions',
		'menu.camera': 'PC webcam',
		'menu.droid': 'Android',
		'aria.camera': 'Use as PC webcam',
		'camera.title': 'PC webcam',
		'camera.connecting': 'Connecting to the PC…',
		'camera.live': 'Live · {1} fps — pick "handide Camera" in the PC app',
		'camera.switch': 'Switch camera',
		'camera.stop': 'Stop',
		'camera.denied': 'Camera access was denied. Allow it in the browser settings.',
		'camera.noCamera': 'No camera available.',
		'camera.notInstalled': 'Not installed on the PC yet. Run on the PC: handide camera install',
		'camera.missing': 'The PC webcam is not built on the PC (node native/build.mjs).',
		'camera.unsupported': 'The PC webcam works on Windows PCs only for now.',
		'camera.replaced': 'Another phone took over the webcam.',
		'camera.lost': 'Connection lost — reconnecting…',
		'menu.quickOpen': 'Go to File',
		'menu.palette': 'Command',
		'menu.save': 'Save',
		'menu.undo': 'Undo',
		'menu.redo': 'Redo',
		'menu.find': 'Find',
		'menu.pc': 'PC',
		'pc.update': 'Update handremote on this PC to open it from here.',
		'pc.preview': 'PC windows (handremote)',
		'pc.open': "Open this PC's screen",
		'pc.noticeTitle': 'Open the PC screen',
		'pc.notice': "Shows this PC's windows on the phone with handremote. What you tap and type here happens on the PC.",
		'pc.noticeAgain': 'Show this next time',
		'pc.noticeOpen': 'Open',
		'pc.guideTitle': 'PC screen (handremote)',
		'pc.guide': "Opens this PC's windows at the phone's size, to use them from here. It needs handremote running on this PC, and it is not running now. Run these in a terminal on the PC:",
		'pc.guideAfter': 'Once it runs, this icon opens it.',
		'pc.copy': 'Copy commands',
		'pc.copied': 'Commands copied',
		'pc.never': "Don't use",
		'pc.hidden': 'Turn the icon back on in Settings.',
		'action.ok': 'OK',
		'settings.remote': 'PC remote icon',
		'settings.camera': 'PC webcam icon',
		'settings.push': 'Notifications (finished downloads…)',
		'notifications.title': 'Notification history',
		'notifications.empty': 'No notifications yet.',
		'notifications.clear': 'Clear history',
		'notifications.recent': 'Recent notifications · {1}',
		'notifications.image': 'Image saved',
		'notifications.export': 'Export file',
		'notifications.email': 'Email file',
		'notifications.recipient': 'Recipient email',
		'notifications.recipientSaved': 'Recipient email saved',
		'notifications.sender': 'Sender account',
		'notifications.senderReady': 'Sender account configured',
		'notifications.senderNeeded': 'Set up a sender account to email the file.',
		'notifications.sending': 'Sending…',
		'notifications.sent': 'The history file was sent to the mail server.',
		'notifications.mailFailed': 'Could not send. Check the sender settings and try again.',
		'notifications.authFailed': 'Mail sign-in failed. Check the username and app password.',
		'notifications.settingsFailed': 'Could not save. Check the mail settings.',
		'notifications.from': 'Sender email',
		'notifications.host': 'SMTP server',
		'notifications.port': 'Port',
		'notifications.user': 'Username',
		'notifications.password': 'Password / app password',
		'notifications.passwordKeep': 'Leave blank to keep the saved password',
		'notifications.security': 'Connection security',
		'notifications.save': 'Save',
		'push.on': 'Notifications on',
		'push.off': 'Notifications off',
		'push.denied': 'Notifications are blocked. Allow them in Settings → Notifications → handide.',
		'push.failed': 'Could not turn notifications on.',
		'push.homeTitle': 'Add handide to the Home Screen first',
		'push.home': 'On iPhone, only an app on the Home Screen may notify. In Safari tap Share (□↑) → "Add to Home Screen", open handide from that icon, and turn notifications on here again.',
		'settings.on': 'On',
		'settings.off': 'Off',
		'view.terminal': 'Terminal',
		'view.ai': 'AI · Extensions',
		'action.copy': 'Copy',
		'action.paste': 'Paste',
		'action.newTerminal': 'New Terminal',
		'action.killTerminal': 'Kill Terminal',
		'action.attach': 'Attach File',
		'action.gallery': 'Uploads',
		'gallery.empty': 'Nothing uploaded yet. Tap + to add a file.',
		'gallery.failed': 'The image list could not be loaded.',
		'gallery.delete': 'Delete this item?',
		'gallery.deleted': 'Deleted.',
		'gallery.use': 'Send to agent',
		'gallery.copyPath': 'Copy path',
		'gallery.copyImage': 'Copy image',
		'gallery.imageCopied': 'Image copied. Paste it where you need it.',
		'gallery.copyFailed': 'This browser would not copy the image. Long-press the image instead.',
		'aria.deleteImage': 'Delete image',
		'action.voice': 'Voice Input',
		'action.cancel': 'Cancel',
		'action.insert': 'Insert',
		'action.reconnect': 'Reconnect',
		'action.back': '‹ Back',
		'img.needExt': 'The handide extension is needed to save an image.',
		'img.tooBig': 'Only images up to 15MB can be attached.',
		'img.saving': 'Saving the image…',
		'img.saveFailed': 'The image could not be saved.',
		'img.reference': 'Please check this screenshot: {1}',
		'file.reference': 'Please check this file: {1}',
		'upload.inserted': 'Put into the input box',
		'gallery.open': 'Open in editor',
		'gallery.search': 'Search',
		'gallery.sortNew': 'Newest',
		'gallery.sortOld': 'Oldest',
		'gallery.sortName': 'Name',
		'gallery.sortSize': 'Size',
		'gallery.sortType': 'Type',
		'gallery.favorite': 'Favorite',
		'gallery.unfavorite': 'Unfavorite',
		'gallery.favOnly': 'Favorites only',
		'gallery.rename': 'Rename',
		'gallery.renameAsk': 'New name',
		'gallery.renamed': 'Renamed.',
		'gallery.noMatch': 'Nothing matches.',
		'gallery.select': 'Select',
		'gallery.selected': '{1} selected',
		'gallery.selectAll': 'Select all',
		'gallery.deleteAll': 'Delete all',
		'gallery.deleteSome': 'Delete {1} item(s)?',
		'gallery.deleteAllAsk': 'Delete all {1} uploaded items?',
		'gallery.deletedN': '{1} deleted.',
		'gallery.share': 'Share',
		'gallery.link': 'Link · QR',
		'share.again': 'Ready: tap Share once more.',
		'share.until': 'Opens until {1}',
		'share.copyLink': 'Copy link',
		'share.linkCopied': 'Link copied.',
		'share.failed': 'The link could not be made.',
		'file.download': 'Save to phone',
		'file.iosInstall': 'iOS install link',
		'file.iosHttps': 'An iOS install link needs the HTTPS (ts.net) address of this PC.',
		'file.iosBad': 'This .ipa could not be read: {1}',
		'file.openPage': 'Open the install page',
		'file.saving': 'Saving the file…',
		'img.inserted': '{1} saved and inserted',
		'img.saved': 'Saved to {1}. Paste it into the agent input box.',
		'img.failed': 'The image could not be attached: {1}',
		'img.tapToCopy': 'Tap to copy the path',
		'away.busy': '{1} is still working in the previous page…',
		'away.done': '{1} finished in the previous page · View',
		'away.waiting': '{1} is waiting for you in the previous page · View',
		'away.stillBusy': 'Still working. It opens here when it is done.',
		'away.askTitle': '{1} is still working in the page you had open before',
		'away.askBody': 'Take it over here now: the step it is on is cut off, and you continue the conversation here. Or let it finish there: it opens here when it is done.',
		'away.takeNow': 'Take over now',
		'away.whenDone': 'When it is done',
		'away.opened': 'Opened what {1} did while you were away',
		'away.openFailed': 'Could not open the session ({1}).',
		'network.retrying': 'Reconnecting…',
		'img.copied': 'Copied. Paste it into the agent input box.',
		'sheet.terminal': 'Long-press here to paste → send to the terminal',
		'term.placeholder': 'Type here, Enter for a new line, ➤ runs it',
		'term.send': 'Send to the terminal',
		'term.on': 'Terminal input box on',
		'term.off': 'Terminal input box off (the {1} key turns it back on)',
		'sheet.placeholder': 'Type here (any language) → insert',
		'sheet.failed': 'Could not insert the text. Your input was kept.',
		'need.create': 'Creating a file needs the handide extension (check that the folder is trusted).',
		'need.open': 'Opening a file needs the handide extension (check that the folder is trusted).',
		'need.folder': 'Changing the folder needs the handide extension.',
		'prompt.newFolder': 'New folder name (inside {1}/)',
		'prompt.newFile': 'New file name (inside {1}/)',
		'create.failed': 'Could not create it: {1} (it already exists, or the name is not valid)',
		'folder.unreadable': 'This folder cannot be read.',
		'folder.opening': 'Opening the folder… the page will reload.',
		'drawer.selectFolder': 'Select folder',
		'drawer.parent': 'Parent folder',
		'drawer.noSubfolders': 'No subfolders here.',
		'drawer.find': 'Find a file or folder',
		'drawer.findNone': 'No file or folder with that name.',
		'drawer.findMore': 'Only the first matches are shown; type more of the name.',
		'drawer.openHere': 'Open this folder',
		'drawer.noFolder': 'No folder',
		'drawer.empty': 'No folder is open.',
		'drawer.waiting': 'Waiting for the handide extension. Check that the folder is trusted.',
		'drawer.openFolder': 'Open folder',
		'drawer.more': '… {1} more',
		'info.noRepo': 'Not in a git repository: this folder is only on this PC.',
		'info.noRemote': 'A git repository with no remote: it is only on this PC.',
		'info.failed': 'This folder cannot be read.',
		'info.branch': 'Branch {1}',
		'info.copyLink': 'Copy link',
		'info.open': 'Open',
		'info.copyPath': 'Copy path',
		'info.copied': 'Copied.',
		'word.drives': 'Drives',
		'aria.uploadImage': 'Upload image',
		'aria.newFile': 'New file',
		'aria.newFolder': 'New folder',
		'aria.changeFolder': 'Change folder',
		'aria.refresh': 'Refresh',
		'aria.close': 'Close',
		'aria.save': 'Save',
		'aria.settings': 'Settings',
		'aria.menu': 'Menu',
		'aria.files': 'Files',
		'aria.agents': 'Agents',
		'aria.quickOpen': 'Quick open file',
		'aria.pickAgent': 'Pick an agent',
		'aria.hideKeyboard': 'Hide the keyboard',
		'aria.manageExt': 'Manage {1}',
		'aria.settingsExt': 'Settings for {1}',
		'count.views': '{1}',
		'clip.empty': 'The clipboard is empty.',
		'clip.copiedSelection': 'The selection was copied.',
		'clip.iframeCopy': 'Use the copy button, or long-press, in the extension result.',
		'clip.iframePaste': 'Long-press the extension input box, then choose paste.',
		'clip.pasted': 'Pasted.',
		'ext.listFailed': 'The extension list could not be loaded.',
		'ext.manageList': 'Manage extensions ›',
		'ext.manageHint': 'Show or hide · disable · uninstall · settings · install',
		'ext.show': 'Show {1} in the list',
		'ext.hide': 'Hide {1} from the list',
		'ext.install': '＋ Install extension',
		'ext.installHint': 'Find by name in the marketplace',
		'ext.disabled': 'Disabled · {1}',
		'ext.none': 'No installed extensions.',
		'ext.openSettingsFailed': 'The extension settings could not be opened.',
		'ext.openManageFailed': 'The extension management page could not be opened.',
		'ext.manage': 'Manage',
		'ext.settings': 'Settings',
		'ext.reorder': 'Drag to reorder {1}',
		'ext.orderSaved': 'Extension order saved',
		'ext.orderFailed': 'Could not save the order to this PC. Kept in this browser; it will retry.',
		'ext.searchPlaceholder': 'Search the marketplace',
		'ext.searching': 'Searching…',
		'ext.searchFailed': 'The marketplace could not be reached.',
		'ext.noResults': 'No extensions found.',
		'ext.installs': '{1} installs',
		'ext.installAction': 'Install',
		'ext.installingBadge': 'Installing…',
		'ext.installedBadge': 'Installed',
		'ext.installDone': '{1} installed.',
		'ext.installFailed': '{1} could not be installed. {2}',
		'ext.reloadAll': '↻ Reload all extensions',
		'ext.reloadAllHint': 'When extensions failed to load (restarts the extension host)',
		'ext.reloadingAll': 'Restarting the extension host…',
		'ext.reloadedAll': 'Extension host reconnected. Panel loading still needs to be checked.',
		'ext.reloadAllFailed': 'Could not confirm a new extension host. {1}',
		'ext.serverRestartNeeded': 'Restart the handide server on the PC, then refresh this page to install the updated companion.',
		'ext.reload': 'Recreate view',
		'ext.reloading': 'Reloading {1}…',
		'ext.reloaded': '{1} view recreation requested. Wait for the panel to load.',
		'ext.reloadFailed': '{1} could not be reloaded; try reloading all extensions. {2}',
		'voice.unsupported': 'This browser has no speech recognition. Use the microphone button on the keyboard.',
		'voice.micDenied': 'The microphone needs permission. Allow the microphone for this site in your browser settings.',
		'voice.error': 'Speech recognition error: {1}',
		'voice.startFailed': 'Speech recognition could not be started: {1}',
		'voice.copied': 'Copied: long-press the input box to paste\n{1}',
		'voice.listening': 'Listening… your words go into the input box',
		'notice.insecure': 'VS Code connects only over HTTPS or localhost (this page is http). Open the QR code or link handide shows on the PC.',
		'link.open': 'Open link',
		'preview.browser': 'Open in browser',
		'notice.offline': 'The connection was lost. It is checked again automatically once the network is back.',
		'standdown.notice': 'The phone layout is off: this VS Code ({1}) changed what it relies on, so plain VS Code is shown. On the PC, update handide or run "npm run check" in its folder.',
		'trust.notice': 'Trust this folder so that views, file opening and agent extensions work.',
		'trust.manage': 'Manage trust',
		'settings.language': 'Language',
		'settings.title': 'Settings',
		'devices.offline': 'Offline',
		'devices.switching': 'Opening {1}…',
		'devices.unreachable': '{1} is offline. Start handide on that PC.',
	},
	ko: {
		'startup.loading': '작업 화면을 여는 중…',
		'key.input': '가',
		'menu.editor': '코드',
		'menu.files': '파일',
		'menu.terminal': '터미널',
		'menu.ai': 'AI·확장',
		'menu.extensions': '확장 관리',
		'menu.camera': 'PC 웹캠',
		'menu.droid': 'Android',
		'aria.camera': 'PC 웹캠으로 사용',
		'camera.title': 'PC 웹캠',
		'camera.connecting': 'PC에 연결 중…',
		'camera.live': '송출 중 · {1} fps — PC 앱에서 "handide Camera"를 선택하세요',
		'camera.switch': '카메라 전환',
		'camera.stop': '중지',
		'camera.denied': '카메라 권한이 거부되었습니다. 브라우저 설정에서 허용해 주세요.',
		'camera.noCamera': '사용할 수 있는 카메라가 없습니다.',
		'camera.notInstalled': 'PC에 아직 설치되지 않았습니다. PC에서 실행: handide camera install',
		'camera.missing': 'PC에 웹캠 구성 요소가 빌드되지 않았습니다 (node native/build.mjs).',
		'camera.unsupported': 'PC 웹캠은 현재 Windows PC에서만 동작합니다.',
		'camera.replaced': '다른 휴대폰이 웹캠을 이어받았습니다.',
		'camera.lost': '연결이 끊겼습니다. 다시 연결하는 중…',
		'menu.quickOpen': '파일 찾기',
		'menu.palette': '명령',
		'menu.save': '저장',
		'menu.undo': '실행 취소',
		'menu.redo': '다시 실행',
		'menu.find': '찾기',
		'menu.pc': 'PC 화면',
		'pc.update': '이 PC의 handremote를 업데이트하면 여기서 열 수 있습니다.',
		'pc.preview': 'PC 창 (handremote)',
		'pc.open': '이 PC 화면 열기',
		'pc.noticeTitle': 'PC 화면 열기',
		'pc.notice': 'handremote로 이 PC의 창을 휴대폰에서 엽니다. 여기서 누르고 입력한 것은 PC에서 그대로 실행됩니다.',
		'pc.noticeAgain': '다음에도 이 알림 보기',
		'pc.noticeOpen': '열기',
		'pc.guideTitle': 'PC 원격 화면 (handremote)',
		'pc.guide': '이 PC의 창을 휴대폰 크기로 열어 여기서 조작하는 기능입니다. 이 PC에서 handremote가 실행 중이어야 하는데 지금은 꺼져 있습니다. PC의 터미널에서 아래 명령을 실행하세요.',
		'pc.guideAfter': '실행되면 이 아이콘으로 바로 열립니다.',
		'pc.copy': '명령 복사',
		'pc.copied': '명령을 복사했습니다',
		'pc.never': '사용 안 함',
		'pc.hidden': '설정에서 아이콘을 다시 켤 수 있습니다.',
		'action.ok': '확인',
		'settings.remote': 'PC 원격 아이콘',
		'settings.camera': 'PC 웹캠 아이콘',
		'settings.push': '알림 (다운로드 완료 등)',
		'notifications.title': '알림 이력',
		'notifications.empty': '아직 알림이 없습니다.',
		'notifications.clear': '이력 지우기',
		'notifications.recent': '최근 알림 · {1}',
		'notifications.image': '이미지 저장 완료',
		'notifications.export': '파일 내보내기',
		'notifications.email': '메일로 보내기',
		'notifications.recipient': '받는 메일 주소',
		'notifications.recipientSaved': '받는 메일 주소를 저장했습니다',
		'notifications.sender': '발신 계정 설정',
		'notifications.senderReady': '발신 계정 설정됨',
		'notifications.senderNeeded': '파일을 메일로 보내려면 발신 계정을 설정하세요.',
		'notifications.sending': '전송 중…',
		'notifications.sent': '이력 파일을 메일 서버에 전달했습니다.',
		'notifications.mailFailed': '보내지 못했습니다. 발신 계정을 확인한 뒤 다시 시도하세요.',
		'notifications.authFailed': '메일 로그인에 실패했습니다. 아이디와 앱 비밀번호를 확인하세요.',
		'notifications.settingsFailed': '저장하지 못했습니다. 메일 설정을 확인하세요.',
		'notifications.from': '보내는 메일 주소',
		'notifications.host': 'SMTP 서버',
		'notifications.port': '포트',
		'notifications.user': '사용자 이름',
		'notifications.password': '비밀번호 / 앱 비밀번호',
		'notifications.passwordKeep': '비워 두면 저장된 비밀번호 유지',
		'notifications.security': '연결 보안',
		'notifications.save': '저장',
		'push.on': '알림이 켜졌습니다',
		'push.off': '알림을 껐습니다',
		'push.denied': '알림이 차단되어 있습니다. 설정 → 알림 → handide에서 허용하세요.',
		'push.failed': '알림을 켜지 못했습니다.',
		'push.homeTitle': '먼저 handide를 홈 화면에 추가하세요',
		'push.home': 'iPhone에서는 홈 화면에 추가한 앱만 알림을 받을 수 있습니다. Safari에서 공유(□↑) → "홈 화면에 추가"를 누르고, 홈 화면의 handide 아이콘으로 연 다음 여기서 알림을 다시 켜세요.',
		'settings.on': '켬',
		'settings.off': '끔',
		'view.terminal': '터미널',
		'view.ai': 'AI·확장',
		'action.copy': '복사',
		'action.paste': '붙여넣기',
		'action.newTerminal': '새 터미널',
		'action.killTerminal': '터미널 종료',
		'action.attach': '파일 첨부',
		'action.gallery': '업로드한 파일',
		'gallery.empty': '아직 올린 파일이 없습니다. +를 눌러 추가하세요.',
		'gallery.failed': '이미지 목록을 불러오지 못했습니다.',
		'gallery.delete': '이 항목을 삭제할까요?',
		'gallery.deleted': '삭제했습니다.',
		'gallery.use': '에이전트에 보내기',
		'gallery.copyPath': '경로 복사',
		'gallery.copyImage': '이미지 복사',
		'gallery.imageCopied': '이미지를 복사했습니다. 필요한 곳에 붙여넣으세요.',
		'gallery.copyFailed': '이 브라우저에서는 이미지를 복사할 수 없습니다. 이미지를 길게 눌러 주세요.',
		'aria.deleteImage': '이미지 삭제',
		'action.voice': '음성 입력',
		'action.cancel': '취소',
		'action.insert': '삽입',
		'action.reconnect': '다시 연결',
		'action.back': '‹ 뒤로',
		'img.needExt': '이미지를 저장하려면 handide 확장이 필요합니다.',
		'img.tooBig': '이미지는 15MB 이하만 첨부할 수 있습니다.',
		'img.saving': '이미지를 저장하는 중…',
		'img.saveFailed': '이미지를 저장하지 못했습니다.',
		'img.reference': '이 스크린샷을 확인해 주세요: {1}',
		'file.reference': '이 파일을 확인해 주세요: {1}',
		'upload.inserted': '입력창에 넣었습니다',
		'gallery.open': '편집기에서 열기',
		'gallery.search': '검색',
		'gallery.sortNew': '최근순',
		'gallery.sortOld': '오래된순',
		'gallery.sortName': '이름순',
		'gallery.sortSize': '크기순',
		'gallery.sortType': '종류순',
		'gallery.favorite': '즐겨찾기',
		'gallery.unfavorite': '즐겨찾기 해제',
		'gallery.favOnly': '즐겨찾기만',
		'gallery.rename': '이름 바꾸기',
		'gallery.renameAsk': '새 이름',
		'gallery.renamed': '이름을 바꿨습니다.',
		'gallery.noMatch': '맞는 파일이 없습니다.',
		'gallery.select': '선택',
		'gallery.selected': '{1}개 선택',
		'gallery.selectAll': '모두 선택',
		'gallery.deleteAll': '전체 삭제',
		'gallery.deleteSome': '{1}개를 삭제할까요?',
		'gallery.deleteAllAsk': '업로드한 {1}개를 모두 삭제할까요?',
		'gallery.deletedN': '{1}개를 삭제했습니다.',
		'gallery.share': '공유',
		'gallery.link': '링크·QR',
		'share.again': '준비됐습니다. 공유를 한 번 더 누르세요.',
		'share.until': '{1}까지 열 수 있습니다',
		'share.copyLink': '링크 복사',
		'share.linkCopied': '링크를 복사했습니다.',
		'share.failed': '링크를 만들지 못했습니다.',
		'file.download': '폰으로 받기',
		'file.iosInstall': 'iOS 설치 링크',
		'file.iosHttps': 'iOS 설치 링크는 이 PC의 HTTPS(ts.net) 주소로 열었을 때만 만들 수 있습니다.',
		'file.iosBad': '.ipa를 읽지 못했습니다: {1}',
		'file.openPage': '설치 페이지 열기',
		'file.saving': '파일을 저장하는 중…',
		'img.inserted': '{1} 저장 및 입력 완료',
		'img.saved': '{1}에 저장했습니다. 에이전트 입력창에 붙여넣으세요.',
		'img.failed': '이미지 첨부 실패: {1}',
		'img.tapToCopy': '탭해서 경로 복사',
		'away.busy': '이전 화면에서 {1} 작업 중…',
		'away.done': '이전 화면의 {1} 작업 완료 · 보기',
		'away.waiting': '이전 화면의 {1}이(가) 확인을 기다림 · 보기',
		'away.stillBusy': '아직 작업 중입니다. 끝나면 여기에 열립니다.',
		'away.askTitle': '전에 열어 둔 페이지에서 {1}이(가) 아직 작업 중입니다',
		'away.askBody': '지금 여기로 가져오면 하던 단계는 끊기고, 대화는 여기서 이어집니다. 그대로 두면 끝난 뒤 여기에 열립니다.',
		'away.takeNow': '지금 가져오기',
		'away.whenDone': '끝나면 열기',
		'away.opened': '자리를 비운 동안 {1}이(가) 한 작업을 열었습니다',
		'away.openFailed': '세션을 열지 못했습니다 ({1}).',
		'network.retrying': '다시 연결하는 중…',
		'img.copied': '복사했습니다. 에이전트 입력창에 붙여넣으세요.',
		'sheet.terminal': '여기에 길게 눌러 붙여넣기 → 터미널로 보내기',
		'term.placeholder': '여기에 입력 (한글 OK), Enter는 줄바꿈, ➤로 실행',
		'term.send': '터미널로 보내기',
		'term.on': '터미널 입력란 켜짐',
		'term.off': '터미널 입력란 꺼짐 ({1} 키로 다시 켜기)',
		'sheet.placeholder': '여기에 입력 (한글 OK) → 삽입',
		'sheet.failed': '삽입하지 못했습니다. 입력한 내용은 유지됩니다.',
		'need.create': '파일을 만들려면 handide 확장이 필요합니다 (폴더 신뢰 확인).',
		'need.open': '파일을 열려면 handide 확장이 필요합니다 (폴더 신뢰 확인).',
		'need.folder': '폴더를 바꾸려면 handide 확장이 필요합니다.',
		'prompt.newFolder': '새 폴더 이름 ({1}/ 안에)',
		'prompt.newFile': '새 파일 이름 ({1}/ 안에)',
		'create.failed': '만들지 못했습니다: {1} (이미 있거나 이름이 잘못됨)',
		'folder.unreadable': '폴더를 읽을 수 없습니다.',
		'folder.opening': '폴더를 여는 중… 페이지가 다시 로드됩니다.',
		'drawer.selectFolder': '폴더 선택',
		'drawer.parent': '상위 폴더',
		'drawer.noSubfolders': '하위 폴더가 없습니다.',
		'drawer.find': '파일·폴더 찾기',
		'drawer.findNone': '그 이름의 파일이나 폴더가 없습니다.',
		'drawer.findMore': '앞쪽 결과만 보입니다. 이름을 더 입력하세요.',
		'drawer.openHere': '이 폴더 열기',
		'drawer.noFolder': '폴더 없음',
		'drawer.empty': '열린 폴더가 없습니다.',
		'drawer.waiting': 'handide 확장을 기다리는 중입니다. 폴더를 신뢰했는지 확인하세요.',
		'drawer.openFolder': '폴더 열기',
		'drawer.more': '… {1}개 더 있음',
		'info.noRepo': 'git 저장소가 아닙니다. 이 PC에만 있는 폴더입니다.',
		'info.noRemote': '원격(remote)이 없는 git 저장소입니다. 이 PC에만 있습니다.',
		'info.failed': '폴더를 읽을 수 없습니다.',
		'info.branch': '브랜치 {1}',
		'info.copyLink': '링크 복사',
		'info.open': '열기',
		'info.copyPath': '경로 복사',
		'info.copied': '복사했습니다.',
		'word.drives': '드라이브',
		'aria.uploadImage': '이미지 업로드',
		'aria.newFile': '새 파일',
		'aria.newFolder': '새 폴더',
		'aria.changeFolder': '폴더 변경',
		'aria.refresh': '새로고침',
		'aria.close': '닫기',
		'aria.save': '저장',
		'aria.settings': '환경설정',
		'aria.menu': '메뉴',
		'aria.files': '파일',
		'aria.agents': '에이전트',
		'aria.quickOpen': '파일 빠른 열기',
		'aria.pickAgent': '에이전트 선택',
		'aria.hideKeyboard': '키보드 내리기',
		'aria.manageExt': '{1} 관리',
		'aria.settingsExt': '{1} 설정',
		'count.views': '{1}개',
		'clip.empty': '클립보드가 비어 있습니다.',
		'clip.copiedSelection': '선택한 내용을 복사했습니다.',
		'clip.iframeCopy': '확장 결과의 복사 버튼이나 길게 누르기를 사용해 주세요.',
		'clip.iframePaste': '확장 입력창을 길게 누른 뒤 붙여넣기를 선택하세요.',
		'clip.pasted': '붙여넣었습니다.',
		'ext.listFailed': '확장 목록을 가져오지 못했습니다.',
		'ext.manageList': '확장 관리 ›',
		'ext.manageHint': '목록 표시·숨김·사용 안 함·제거·설정·설치',
		'ext.show': '{1}을(를) 목록에 표시',
		'ext.hide': '{1}을(를) 목록에서 숨기기',
		'ext.install': '＋ 확장 설치',
		'ext.installHint': '마켓플레이스에서 이름으로 찾기',
		'ext.disabled': '사용 안 함 · {1}',
		'ext.none': '설치된 확장이 없습니다.',
		'ext.openSettingsFailed': '확장 설정을 열지 못했습니다.',
		'ext.openManageFailed': '확장 관리 화면을 열지 못했습니다.',
		'ext.manage': '관리',
		'ext.settings': '설정',
		'ext.reorder': '{1} 순서 변경: 드래그',
		'ext.orderSaved': '확장 순서를 저장했습니다',
		'ext.orderFailed': 'PC에 순서를 저장하지 못했습니다. 이 브라우저에 보관하고 다시 시도합니다.',
		'ext.searchPlaceholder': '마켓플레이스 검색',
		'ext.searching': '검색 중…',
		'ext.searchFailed': '마켓플레이스에 연결하지 못했습니다.',
		'ext.noResults': '찾은 확장이 없습니다.',
		'ext.installs': '{1}회 설치',
		'ext.installAction': '설치',
		'ext.installingBadge': '설치 중…',
		'ext.installedBadge': '설치됨',
		'ext.installDone': '{1} 설치 완료.',
		'ext.installFailed': '{1}을(를) 설치하지 못했습니다. {2}',
		'ext.reloadAll': '↻ 전체 확장 다시 불러오기',
		'ext.reloadAllHint': '확장이 로드되지 않을 때 (확장 호스트 재시작)',
		'ext.reloadingAll': '확장 호스트를 재시작하는 중…',
		'ext.reloadedAll': '새 확장 호스트에 연결됐습니다. 패널 로딩은 별도로 확인해 주세요.',
		'ext.reloadAllFailed': '새 확장 호스트의 연결을 확인하지 못했습니다. {1}',
		'ext.serverRestartNeeded': '업데이트된 동반 확장을 설치하려면 PC의 handide 서버를 재시작한 후 이 페이지를 새로고침하세요.',
		'ext.reload': '화면 다시 불러오기',
		'ext.reloading': '{1} 다시 불러오는 중…',
		'ext.reloaded': '{1} 화면 재생성을 요청했습니다. 패널이 로드될 때까지 기다려 주세요.',
		'ext.reloadFailed': '{1}을(를) 다시 불러오지 못했습니다. 전체 다시 불러오기를 해 보세요. {2}',
		'voice.unsupported': '이 브라우저는 음성 인식을 지원하지 않습니다. 키보드의 마이크 버튼을 쓰세요.',
		'voice.micDenied': '마이크 권한이 필요합니다. 브라우저 설정에서 이 사이트의 마이크를 허용하세요.',
		'voice.error': '음성 인식 오류: {1}',
		'voice.startFailed': '음성 인식을 시작하지 못했습니다: {1}',
		'voice.copied': '복사됨: 입력창을 길게 눌러 붙여넣으세요\n{1}',
		'voice.listening': '듣는 중… 말하면 입력창에 들어갑니다',
		'notice.insecure': 'HTTPS나 localhost로 접속해야 VS Code가 연결됩니다 (현재 http). PC에서 handide가 띄운 QR이나 링크로 여세요.',
		'link.open': '링크 열기',
		'preview.browser': '브라우저로 열기',
		'notice.offline': '연결이 끊겼습니다. 네트워크가 돌아오면 자동으로 다시 확인합니다.',
		'standdown.notice': '폰 레이아웃을 껐습니다. 이 VS Code({1})가 레이아웃이 기대는 구조를 바꿔서 순정 VS Code를 보여 줍니다. PC에서 handide를 업데이트하거나 handide 폴더에서 "npm run check"를 실행하세요.',
		'trust.notice': '이 폴더를 신뢰해야 화면 전환, 파일 열기, 에이전트 확장이 동작합니다.',
		'trust.manage': '신뢰 설정',
		'settings.language': '언어',
		'settings.title': '설정',
		'devices.offline': '꺼짐',
		'devices.switching': '{1} 여는 중…',
		'devices.unreachable': '{1}이(가) 꺼져 있습니다. 그 PC에서 handide를 실행하세요.',
	},
	ja: {
		'startup.loading': '作業画面を開いています…',
		'key.input': 'あ',
		'menu.editor': 'コード',
		'menu.files': 'ファイル',
		'menu.terminal': 'ターミナル',
		'menu.ai': 'AI・拡張機能',
		'menu.extensions': '拡張機能管理',
		'menu.camera': 'PCウェブカメラ',
		'menu.droid': 'Android',
		'aria.camera': 'PCのウェブカメラとして使う',
		'camera.title': 'PCウェブカメラ',
		'camera.connecting': 'PCに接続中…',
		'camera.live': '配信中 · {1} fps — PCのアプリで「handide Camera」を選んでください',
		'camera.switch': 'カメラ切替',
		'camera.stop': '停止',
		'camera.denied': 'カメラの使用が拒否されました。ブラウザの設定で許可してください。',
		'camera.noCamera': '使えるカメラがありません。',
		'camera.notInstalled': 'PCにまだインストールされていません。PCで実行: handide camera install',
		'camera.missing': 'PCでウェブカメラ部品がビルドされていません (node native/build.mjs)。',
		'camera.unsupported': 'PCウェブカメラは現在Windows PCのみ対応です。',
		'camera.replaced': '別のスマホがウェブカメラを引き継ぎました。',
		'camera.lost': '接続が切れました。再接続中…',
		'menu.quickOpen': 'ファイルへ移動',
		'menu.palette': 'コマンド',
		'menu.save': '保存',
		'menu.undo': '元に戻す',
		'menu.redo': 'やり直す',
		'menu.find': '検索',
		'menu.pc': 'PC 画面',
		'pc.update': 'この PC の handremote を更新するとここから開けます。',
		'pc.preview': 'PC のウィンドウ (handremote)',
		'pc.open': 'この PC の画面を開く',
		'pc.noticeTitle': 'PC の画面を開く',
		'pc.notice': 'handremote でこの PC のウィンドウをスマホで開きます。ここでのタップや入力は PC でそのまま実行されます。',
		'pc.noticeAgain': '次回もこの案内を表示',
		'pc.noticeOpen': '開く',
		'pc.guideTitle': 'PC の画面 (handremote)',
		'pc.guide': 'この PC のウィンドウをスマホのサイズで開いて、ここから操作する機能です。この PC で handremote が動いている必要がありますが、今は止まっています。PC のターミナルで次を実行してください。',
		'pc.guideAfter': '起動すると、このアイコンで開けます。',
		'pc.copy': 'コマンドをコピー',
		'pc.copied': 'コマンドをコピーしました',
		'pc.never': '使わない',
		'pc.hidden': '設定でアイコンを再び表示できます。',
		'action.ok': 'OK',
		'settings.remote': 'PC リモートアイコン',
		'settings.camera': 'PC ウェブカメラアイコン',
		'settings.push': '通知 (ダウンロード完了など)',
		'notifications.title': '通知履歴',
		'notifications.empty': '通知はまだありません。',
		'notifications.clear': '履歴を消去',
		'notifications.recent': '最近の通知 · {1}',
		'notifications.image': '画像を保存しました',
		'notifications.export': 'ファイル出力',
		'notifications.email': 'メールで送信',
		'notifications.recipient': '送信先メールアドレス',
		'notifications.recipientSaved': '送信先を保存しました',
		'notifications.sender': '送信アカウント設定',
		'notifications.senderReady': '送信アカウント設定済み',
		'notifications.senderNeeded': 'メール送信には送信アカウントの設定が必要です。',
		'notifications.sending': '送信中…',
		'notifications.sent': '履歴ファイルをメールサーバーに送信しました。',
		'notifications.mailFailed': '送信できませんでした。送信設定を確認してください。',
		'notifications.authFailed': 'メール認証に失敗しました。ユーザー名とアプリパスワードを確認してください。',
		'notifications.settingsFailed': '保存できませんでした。メール設定を確認してください。',
		'notifications.from': '送信元メールアドレス',
		'notifications.host': 'SMTP サーバー',
		'notifications.port': 'ポート',
		'notifications.user': 'ユーザー名',
		'notifications.password': 'パスワード / アプリパスワード',
		'notifications.passwordKeep': '空欄なら保存済みのパスワードを維持',
		'notifications.security': '接続の暗号化',
		'notifications.save': '保存',
		'push.on': '通知をオンにしました',
		'push.off': '通知をオフにしました',
		'push.denied': '通知がブロックされています。設定 → 通知 → handide で許可してください。',
		'push.failed': '通知をオンにできませんでした。',
		'push.homeTitle': 'まず handide をホーム画面に追加してください',
		'push.home': 'iPhone ではホーム画面に追加したアプリだけが通知を受け取れます。Safari で共有(□↑) →「ホーム画面に追加」、そのアイコンから handide を開き、ここで通知をもう一度オンにしてください。',
		'settings.on': 'オン',
		'settings.off': 'オフ',
		'view.terminal': 'ターミナル',
		'view.ai': 'AI・拡張機能',
		'action.copy': 'コピー',
		'action.paste': '貼り付け',
		'action.newTerminal': '新しいターミナル',
		'action.killTerminal': 'ターミナルを終了',
		'action.attach': 'ファイルを添付',
		'action.gallery': 'アップロードしたファイル',
		'gallery.empty': 'まだ画像がありません。+ で追加できます。',
		'gallery.failed': '画像の一覧を読み込めませんでした。',
		'gallery.delete': 'この画像を削除しますか？',
		'gallery.deleted': '削除しました。',
		'gallery.use': 'エージェントに送る',
		'gallery.copyPath': 'パスをコピー',
		'gallery.copyImage': '画像をコピー',
		'gallery.imageCopied': '画像をコピーしました。必要な所に貼り付けてください。',
		'gallery.copyFailed': 'このブラウザでは画像をコピーできません。画像を長押ししてください。',
		'aria.deleteImage': '画像を削除',
		'action.voice': '音声入力',
		'action.cancel': 'キャンセル',
		'action.insert': '挿入',
		'action.reconnect': '再接続',
		'action.back': '‹ 戻る',
		'img.needExt': '画像を保存するには handide 拡張機能が必要です。',
		'img.tooBig': '添付できる画像は 15MB までです。',
		'img.saving': '画像を保存しています…',
		'img.saveFailed': '画像を保存できませんでした。',
		'img.reference': 'このスクリーンショットを確認してください: {1}',
		'file.reference': 'このファイルを確認してください: {1}',
		'upload.inserted': '入力欄に入れました',
		'gallery.open': 'エディターで開く',
		'gallery.search': '検索',
		'gallery.sortNew': '新しい順',
		'gallery.sortOld': '古い順',
		'gallery.sortName': '名前順',
		'gallery.sortSize': 'サイズ順',
		'gallery.sortType': '種類順',
		'gallery.favorite': 'お気に入り',
		'gallery.unfavorite': 'お気に入り解除',
		'gallery.favOnly': 'お気に入りのみ',
		'gallery.rename': '名前を変更',
		'gallery.renameAsk': '新しい名前',
		'gallery.renamed': '名前を変更しました。',
		'gallery.noMatch': '該当するファイルがありません。',
		'gallery.select': '選択',
		'gallery.selected': '{1}件選択',
		'gallery.selectAll': 'すべて選択',
		'gallery.deleteAll': 'すべて削除',
		'gallery.deleteSome': '{1}件を削除しますか？',
		'gallery.deleteAllAsk': 'アップロードした{1}件をすべて削除しますか？',
		'gallery.deletedN': '{1}件を削除しました。',
		'gallery.share': '共有',
		'gallery.link': 'リンク・QR',
		'share.again': '準備できました。もう一度共有を押してください。',
		'share.until': '{1}まで開けます',
		'share.copyLink': 'リンクをコピー',
		'share.linkCopied': 'リンクをコピーしました。',
		'share.failed': 'リンクを作成できませんでした。',
		'file.download': 'スマホに保存',
		'file.iosInstall': 'iOS インストールリンク',
		'file.iosHttps': 'iOS インストールリンクは、この PC の HTTPS（ts.net）アドレスで開いたときだけ作れます。',
		'file.iosBad': '.ipa を読み取れませんでした: {1}',
		'file.openPage': 'インストールページを開く',
		'file.saving': 'ファイルを保存しています…',
		'img.inserted': '{1} を保存して入力しました',
		'img.saved': '{1} に保存しました。エージェントの入力欄に貼り付けてください。',
		'img.failed': '画像を添付できませんでした: {1}',
		'img.tapToCopy': 'タップしてパスをコピー',
		'away.busy': '前の画面で {1} が作業中…',
		'away.done': '前の画面の {1} の作業が完了 · 表示',
		'away.waiting': '前の画面の {1} が確認を待っています · 表示',
		'away.stillBusy': 'まだ作業中です。終わるとここに開きます。',
		'away.askTitle': '前に開いていたページで {1} がまだ作業中です',
		'away.askBody': '今ここに移すと、作業中のステップは中断され、会話はここで続きます。そのままにすると、終わってからここに開きます。',
		'away.takeNow': '今すぐ移す',
		'away.whenDone': '終わったら開く',
		'away.opened': '離れている間の {1} の作業を開きました',
		'away.openFailed': 'セッションを開けませんでした（{1}）。',
		'network.retrying': '再接続中…',
		'img.copied': 'コピーしました。エージェントの入力欄に貼り付けてください。',
		'sheet.terminal': 'ここを長押しで貼り付け → ターミナルへ送信',
		'term.placeholder': 'ここに入力、Enter で改行、➤ で実行',
		'term.send': 'ターミナルへ送信',
		'term.on': 'ターミナル入力欄オン',
		'term.off': 'ターミナル入力欄オフ（{1} キーで再びオン）',
		'sheet.placeholder': 'ここに入力（日本語可）→ 挿入',
		'sheet.failed': '挿入できませんでした。入力内容は保持されています。',
		'need.create': 'ファイルを作成するには handide 拡張機能が必要です（フォルダが信頼されているか確認してください）。',
		'need.open': 'ファイルを開くには handide 拡張機能が必要です（フォルダが信頼されているか確認してください）。',
		'need.folder': 'フォルダを変更するには handide 拡張機能が必要です。',
		'prompt.newFolder': '新しいフォルダ名（{1}/ 内）',
		'prompt.newFile': '新しいファイル名（{1}/ 内）',
		'create.failed': '作成できませんでした: {1}（すでに存在するか、名前が正しくありません）',
		'folder.unreadable': 'フォルダを読み取れません。',
		'folder.opening': 'フォルダを開いています… ページが再読み込みされます。',
		'drawer.selectFolder': 'フォルダを選択',
		'drawer.parent': '親フォルダ',
		'drawer.noSubfolders': 'サブフォルダはありません。',
		'drawer.find': 'ファイル・フォルダを検索',
		'drawer.findNone': 'その名前のファイルやフォルダはありません。',
		'drawer.findMore': '先頭の結果のみ表示しています。名前をもっと入力してください。',
		'drawer.openHere': 'このフォルダを開く',
		'drawer.noFolder': 'フォルダなし',
		'drawer.empty': '開いているフォルダがありません。',
		'drawer.waiting': 'handide 拡張機能を待っています。フォルダが信頼されているか確認してください。',
		'drawer.openFolder': 'フォルダを開く',
		'drawer.more': '… 他に {1} 件',
		'info.noRepo': 'git リポジトリではありません。この PC にだけあるフォルダです。',
		'info.noRemote': 'リモートのない git リポジトリです。この PC にだけあります。',
		'info.failed': 'このフォルダを読み込めません。',
		'info.branch': 'ブランチ {1}',
		'info.copyLink': 'リンクをコピー',
		'info.open': '開く',
		'info.copyPath': 'パスをコピー',
		'info.copied': 'コピーしました。',
		'word.drives': 'ドライブ',
		'aria.uploadImage': '画像をアップロード',
		'aria.newFile': '新しいファイル',
		'aria.newFolder': '新しいフォルダ',
		'aria.changeFolder': 'フォルダを変更',
		'aria.refresh': '再読み込み',
		'aria.close': '閉じる',
		'aria.save': '保存',
		'aria.settings': '設定',
		'aria.menu': 'メニュー',
		'aria.files': 'ファイル',
		'aria.agents': 'エージェント',
		'aria.quickOpen': 'クイックオープン',
		'aria.pickAgent': 'エージェントを選択',
		'aria.hideKeyboard': 'キーボードを閉じる',
		'aria.manageExt': '{1} を管理',
		'aria.settingsExt': '{1} の設定',
		'count.views': '{1} 件',
		'clip.empty': 'クリップボードが空です。',
		'clip.copiedSelection': '選択範囲をコピーしました。',
		'clip.iframeCopy': '拡張機能の結果では、コピーボタンか長押しを使ってください。',
		'clip.iframePaste': '拡張機能の入力欄を長押しして、貼り付けを選んでください。',
		'clip.pasted': '貼り付けました。',
		'ext.listFailed': '拡張機能の一覧を取得できませんでした。',
		'ext.manageList': '拡張機能の管理 ›',
		'ext.manageHint': '一覧に表示・非表示・無効化・アンインストール・設定・インストール',
		'ext.show': '{1} を一覧に表示',
		'ext.hide': '{1} を一覧から隠す',
		'ext.install': '＋ 拡張機能をインストール',
		'ext.installHint': 'マーケットプレイスで名前から検索',
		'ext.disabled': '無効 · {1}',
		'ext.none': 'インストール済みの拡張機能はありません。',
		'ext.openSettingsFailed': '拡張機能の設定を開けませんでした。',
		'ext.openManageFailed': '拡張機能の管理画面を開けませんでした。',
		'ext.manage': '管理',
		'ext.settings': '設定',
		'ext.reorder': '{1} をドラッグして並べ替え',
		'ext.orderSaved': '拡張機能の順序を保存しました',
		'ext.orderFailed': 'PC に保存できませんでした。このブラウザーに保持して再試行します。',
		'ext.searchPlaceholder': 'マーケットプレイスを検索',
		'ext.searching': '検索中…',
		'ext.searchFailed': 'マーケットプレイスに接続できませんでした。',
		'ext.noResults': '拡張機能が見つかりません。',
		'ext.installs': '{1} インストール',
		'ext.installAction': 'インストール',
		'ext.installingBadge': 'インストール中…',
		'ext.installedBadge': 'インストール済み',
		'ext.installDone': '{1} をインストールしました。',
		'ext.installFailed': '{1} をインストールできませんでした。{2}',
		'ext.reloadAll': '↻ すべての拡張機能を再読み込み',
		'ext.reloadAllHint': '拡張機能が読み込まれないとき（拡張ホストを再起動）',
		'ext.reloadingAll': '拡張ホストを再起動しています…',
		'ext.reloadedAll': '新しい拡張機能ホストに接続しました。パネルの読み込みは別途確認してください。',
		'ext.reloadAllFailed': '新しい拡張機能ホストへの接続を確認できませんでした。{1}',
		'ext.serverRestartNeeded': '更新された連携拡張機能をインストールするには、PC の handide サーバーを再起動し、このページを更新してください。',
		'ext.reload': 'ビューを再作成',
		'ext.reloading': '{1} を再読み込みしています…',
		'ext.reloaded': '{1} のビュー再作成を要求しました。パネルの読み込みをお待ちください。',
		'ext.reloadFailed': '{1} を再読み込みできませんでした。すべての再読み込みを試してください。{2}',
		'voice.unsupported': 'このブラウザは音声認識に対応していません。キーボードのマイクボタンを使ってください。',
		'voice.micDenied': 'マイクの許可が必要です。ブラウザの設定でこのサイトのマイクを許可してください。',
		'voice.error': '音声認識エラー: {1}',
		'voice.startFailed': '音声認識を開始できませんでした: {1}',
		'voice.copied': 'コピーしました: 入力欄を長押しして貼り付けてください\n{1}',
		'voice.listening': '聞き取り中… 話した内容が入力欄に入ります',
		'notice.insecure': 'VS Code に接続するには HTTPS か localhost で開いてください（現在は http）。PC で handide が表示する QR コードかリンクを開いてください。',
		'link.open': 'リンクを開く',
		'preview.browser': 'ブラウザで開く',
		'notice.offline': '接続が切れました。ネットワークが戻ると自動で再確認します。',
		'standdown.notice': 'スマホ用レイアウトをオフにしました。この VS Code（{1}）がレイアウトの前提を変えたため、通常の VS Code を表示しています。PC で handide を更新するか、handide のフォルダーで "npm run check" を実行してください。',
		'trust.notice': 'このフォルダを信頼すると、画面の切り替え・ファイルを開く・エージェント拡張機能が使えます。',
		'trust.manage': '信頼の設定',
		'settings.language': '言語',
		'settings.title': '設定',
		'devices.offline': 'オフライン',
		'devices.switching': '{1} を開いています…',
		'devices.unreachable': '{1} はオフラインです。その PC で handide を起動してください。',
	},
	zh: {
		'startup.loading': '正在打开工作区…',
		'key.input': '中',
		'menu.editor': '代码',
		'menu.files': '文件',
		'menu.terminal': '终端',
		'menu.ai': 'AI·扩展',
		'menu.extensions': '扩展管理',
		'menu.camera': 'PC 摄像头',
		'menu.droid': 'Android',
		'aria.camera': '用作 PC 摄像头',
		'camera.title': 'PC 摄像头',
		'camera.connecting': '正在连接 PC…',
		'camera.live': '正在传输 · {1} fps — 在 PC 应用中选择 "handide Camera"',
		'camera.switch': '切换摄像头',
		'camera.stop': '停止',
		'camera.denied': '摄像头权限被拒绝，请在浏览器设置中允许。',
		'camera.noCamera': '没有可用的摄像头。',
		'camera.notInstalled': 'PC 上尚未安装。请在 PC 上运行: handide camera install',
		'camera.missing': 'PC 上尚未构建摄像头组件 (node native/build.mjs)。',
		'camera.unsupported': 'PC 摄像头目前仅支持 Windows PC。',
		'camera.replaced': '另一台手机接管了摄像头。',
		'camera.lost': '连接已断开，正在重新连接…',
		'menu.quickOpen': '转到文件',
		'menu.palette': '命令',
		'menu.save': '保存',
		'menu.undo': '撤销',
		'menu.redo': '重做',
		'menu.find': '查找',
		'menu.pc': '电脑画面',
		'pc.update': '更新此电脑上的 handremote 后即可在这里打开。',
		'pc.preview': '电脑窗口 (handremote)',
		'pc.open': '打开这台电脑的画面',
		'pc.noticeTitle': '打开电脑画面',
		'pc.notice': '用 handremote 在手机上打开这台电脑的窗口。在这里的点按和输入会直接在电脑上执行。',
		'pc.noticeAgain': '下次仍显示此提示',
		'pc.noticeOpen': '打开',
		'pc.guideTitle': '电脑画面 (handremote)',
		'pc.guide': '以手机尺寸打开这台电脑的窗口并在这里操作。需要这台电脑上运行 handremote，但它现在没有运行。请在电脑的终端里运行以下命令：',
		'pc.guideAfter': '运行后，点这个图标即可打开。',
		'pc.copy': '复制命令',
		'pc.copied': '命令已复制',
		'pc.never': '不使用',
		'pc.hidden': '可在设置中重新打开此图标。',
		'action.ok': '确定',
		'settings.remote': '电脑远程图标',
		'settings.camera': '电脑摄像头图标',
		'settings.push': '通知（下载完成等）',
		'notifications.title': '通知历史',
		'notifications.empty': '暂无通知。',
		'notifications.clear': '清除历史',
		'notifications.recent': '最近通知 · {1}',
		'notifications.image': '图片已保存',
		'notifications.export': '导出文件',
		'notifications.email': '邮件发送',
		'notifications.recipient': '收件邮箱',
		'notifications.recipientSaved': '已保存收件邮箱',
		'notifications.sender': '发件账户设置',
		'notifications.senderReady': '已设置发件账户',
		'notifications.senderNeeded': '请先设置发件账户以发送文件。',
		'notifications.sending': '发送中…',
		'notifications.sent': '历史文件已提交到邮件服务器。',
		'notifications.mailFailed': '无法发送，请检查发件账户后重试。',
		'notifications.authFailed': '邮件登录失败，请检查用户名和应用密码。',
		'notifications.settingsFailed': '无法保存，请检查邮件设置。',
		'notifications.from': '发件邮箱',
		'notifications.host': 'SMTP 服务器',
		'notifications.port': '端口',
		'notifications.user': '用户名',
		'notifications.password': '密码 / 应用密码',
		'notifications.passwordKeep': '留空以保留已保存的密码',
		'notifications.security': '连接安全',
		'notifications.save': '保存',
		'push.on': '通知已开启',
		'push.off': '通知已关闭',
		'push.denied': '通知被阻止。请在 设置 → 通知 → handide 中允许。',
		'push.failed': '无法开启通知。',
		'push.homeTitle': '请先把 handide 添加到主屏幕',
		'push.home': '在 iPhone 上，只有添加到主屏幕的应用才能接收通知。在 Safari 中点分享(□↑) →「添加到主屏幕」，从该图标打开 handide，然后在这里重新开启通知。',
		'settings.on': '开',
		'settings.off': '关',
		'view.terminal': '终端',
		'view.ai': 'AI·扩展',
		'action.copy': '复制',
		'action.paste': '粘贴',
		'action.newTerminal': '新建终端',
		'action.killTerminal': '终止终端',
		'action.attach': '附加文件',
		'action.gallery': '已上传的文件',
		'gallery.empty': '还没有上传图片。点 + 添加。',
		'gallery.failed': '无法加载图片列表。',
		'gallery.delete': '删除这张图片？',
		'gallery.deleted': '已删除。',
		'gallery.use': '发送给智能体',
		'gallery.copyPath': '复制路径',
		'gallery.copyImage': '复制图片',
		'gallery.imageCopied': '图片已复制，可粘贴到需要的地方。',
		'gallery.copyFailed': '此浏览器无法复制图片，请长按图片。',
		'aria.deleteImage': '删除图片',
		'action.voice': '语音输入',
		'action.cancel': '取消',
		'action.insert': '插入',
		'action.reconnect': '重新连接',
		'action.back': '‹ 返回',
		'img.needExt': '保存图片需要 handide 扩展。',
		'img.tooBig': '只能附加 15MB 以内的图片。',
		'img.saving': '正在保存图片…',
		'img.saveFailed': '保存图片失败。',
		'img.reference': '请查看这张截图：{1}',
		'file.reference': '请查看这个文件：{1}',
		'upload.inserted': '已放入输入框',
		'gallery.open': '在编辑器中打开',
		'gallery.search': '搜索',
		'gallery.sortNew': '最新',
		'gallery.sortOld': '最早',
		'gallery.sortName': '名称',
		'gallery.sortSize': '大小',
		'gallery.sortType': '类型',
		'gallery.favorite': '收藏',
		'gallery.unfavorite': '取消收藏',
		'gallery.favOnly': '仅收藏',
		'gallery.rename': '重命名',
		'gallery.renameAsk': '新名称',
		'gallery.renamed': '已重命名。',
		'gallery.noMatch': '没有匹配的文件。',
		'gallery.select': '选择',
		'gallery.selected': '已选 {1} 个',
		'gallery.selectAll': '全选',
		'gallery.deleteAll': '全部删除',
		'gallery.deleteSome': '删除 {1} 个？',
		'gallery.deleteAllAsk': '删除全部 {1} 个上传内容？',
		'gallery.deletedN': '已删除 {1} 个。',
		'gallery.share': '分享',
		'gallery.link': '链接·二维码',
		'share.again': '已准备好，请再按一次分享。',
		'share.until': '{1} 前可打开',
		'share.copyLink': '复制链接',
		'share.linkCopied': '已复制链接。',
		'share.failed': '无法创建链接。',
		'file.download': '保存到手机',
		'file.iosInstall': 'iOS 安装链接',
		'file.iosHttps': '只有通过此电脑的 HTTPS（ts.net）地址打开时才能创建 iOS 安装链接。',
		'file.iosBad': '无法读取此 .ipa：{1}',
		'file.openPage': '打开安装页面',
		'file.saving': '正在保存文件…',
		'img.inserted': '已保存并输入 {1}',
		'img.saved': '已保存到 {1}。请粘贴到智能体输入框。',
		'img.failed': '附加图片失败：{1}',
		'img.tapToCopy': '点按复制路径',
		'away.busy': '{1} 仍在之前的页面中工作…',
		'away.done': '之前页面中的 {1} 已完成 · 查看',
		'away.waiting': '之前页面中的 {1} 正在等待确认 · 查看',
		'away.stillBusy': '仍在工作，完成后会在这里打开。',
		'away.askTitle': '之前打开的页面中，{1} 仍在工作',
		'away.askBody': '现在移到这里：正在进行的步骤会中断，对话在这里继续。保持不动：完成后会在这里打开。',
		'away.takeNow': '现在移过来',
		'away.whenDone': '完成后打开',
		'away.opened': '已打开离开期间 {1} 完成的工作',
		'away.openFailed': '无法打开会话（{1}）。',
		'network.retrying': '正在重新连接…',
		'img.copied': '已复制。请粘贴到智能体输入框。',
		'sheet.terminal': '长按此处粘贴 → 发送到终端',
		'term.placeholder': '在此输入，Enter 换行，➤ 执行',
		'term.send': '发送到终端',
		'term.on': '终端输入框已开启',
		'term.off': '终端输入框已关闭（按 {1} 键重新开启）',
		'sheet.placeholder': '在此输入（支持中文）→ 插入',
		'sheet.failed': '无法插入文本，输入内容已保留。',
		'need.create': '创建文件需要 handide 扩展（请确认已信任该文件夹）。',
		'need.open': '打开文件需要 handide 扩展（请确认已信任该文件夹）。',
		'need.folder': '更改文件夹需要 handide 扩展。',
		'prompt.newFolder': '新文件夹名称（在 {1}/ 内）',
		'prompt.newFile': '新文件名称（在 {1}/ 内）',
		'create.failed': '创建失败：{1}（已存在，或名称无效）',
		'folder.unreadable': '无法读取该文件夹。',
		'folder.opening': '正在打开文件夹… 页面将重新加载。',
		'drawer.selectFolder': '选择文件夹',
		'drawer.parent': '上级文件夹',
		'drawer.noSubfolders': '没有子文件夹。',
		'drawer.find': '查找文件或文件夹',
		'drawer.findNone': '没有这个名称的文件或文件夹。',
		'drawer.findMore': '只显示前面的结果，请输入更多名称。',
		'drawer.openHere': '打开此文件夹',
		'drawer.noFolder': '没有文件夹',
		'drawer.empty': '没有打开的文件夹。',
		'drawer.waiting': '正在等待 handide 扩展。请确认已信任该文件夹。',
		'drawer.openFolder': '打开文件夹',
		'drawer.more': '… 还有 {1} 个',
		'info.noRepo': '不是 git 仓库：这个文件夹只在这台电脑上。',
		'info.noRemote': '没有远程仓库的 git 仓库：只在这台电脑上。',
		'info.failed': '无法读取这个文件夹。',
		'info.branch': '分支 {1}',
		'info.copyLink': '复制链接',
		'info.open': '打开',
		'info.copyPath': '复制路径',
		'info.copied': '已复制。',
		'word.drives': '驱动器',
		'aria.uploadImage': '上传图片',
		'aria.newFile': '新建文件',
		'aria.newFolder': '新建文件夹',
		'aria.changeFolder': '更改文件夹',
		'aria.refresh': '刷新',
		'aria.close': '关闭',
		'aria.save': '保存',
		'aria.settings': '设置',
		'aria.menu': '菜单',
		'aria.files': '文件',
		'aria.agents': '智能体',
		'aria.quickOpen': '快速打开文件',
		'aria.pickAgent': '选择智能体',
		'aria.hideKeyboard': '收起键盘',
		'aria.manageExt': '管理 {1}',
		'aria.settingsExt': '{1} 的设置',
		'count.views': '{1} 个',
		'clip.empty': '剪贴板为空。',
		'clip.copiedSelection': '已复制所选内容。',
		'clip.iframeCopy': '请在扩展结果中使用复制按钮或长按。',
		'clip.iframePaste': '请长按扩展输入框，然后选择粘贴。',
		'clip.pasted': '已粘贴。',
		'ext.listFailed': '无法获取扩展列表。',
		'ext.manageList': '扩展管理 ›',
		'ext.manageHint': '在列表中显示·隐藏·禁用·卸载·设置·安装',
		'ext.show': '在列表中显示 {1}',
		'ext.hide': '从列表中隐藏 {1}',
		'ext.install': '＋ 安装扩展',
		'ext.installHint': '在应用市场中按名称查找',
		'ext.disabled': '已禁用 · {1}',
		'ext.none': '没有已安装的扩展。',
		'ext.openSettingsFailed': '无法打开扩展设置。',
		'ext.openManageFailed': '无法打开扩展管理页面。',
		'ext.manage': '管理',
		'ext.settings': '设置',
		'ext.reorder': '拖动以调整 {1} 的顺序',
		'ext.orderSaved': '已保存扩展顺序',
		'ext.orderFailed': '无法保存到电脑，已保留在此浏览器中，稍后重试。',
		'ext.searchPlaceholder': '搜索应用市场',
		'ext.searching': '正在搜索…',
		'ext.searchFailed': '无法连接应用市场。',
		'ext.noResults': '未找到扩展。',
		'ext.installs': '{1} 次安装',
		'ext.installAction': '安装',
		'ext.installingBadge': '正在安装…',
		'ext.installedBadge': '已安装',
		'ext.installDone': '{1} 已安装。',
		'ext.installFailed': '无法安装 {1}。{2}',
		'ext.reloadAll': '↻ 重新加载所有扩展',
		'ext.reloadAllHint': '扩展加载失败时（重启扩展主机）',
		'ext.reloadingAll': '正在重启扩展主机…',
		'ext.reloadedAll': '扩展已重新加载。',
		'ext.reload': '重新加载',
		'ext.reloading': '正在重新加载 {1}…',
		'ext.reloaded': '{1} 已重新加载。',
		'ext.reloadFailed': '无法重新加载 {1}，请尝试重新加载所有扩展。{2}',
		'voice.unsupported': '此浏览器不支持语音识别。请使用键盘上的麦克风按钮。',
		'voice.micDenied': '需要麦克风权限。请在浏览器设置中允许本站使用麦克风。',
		'voice.error': '语音识别错误：{1}',
		'voice.startFailed': '无法启动语音识别：{1}',
		'voice.copied': '已复制：请长按输入框粘贴\n{1}',
		'voice.listening': '正在聆听… 说话内容会进入输入框',
		'notice.insecure': '必须通过 HTTPS 或 localhost 访问才能连接 VS Code（当前为 http）。请打开 PC 上 handide 显示的二维码或链接。',
		'link.open': '打开链接',
		'preview.browser': '在浏览器中打开',
		'notice.offline': '连接已断开。网络恢复后会自动重新检查。',
		'standdown.notice': '已关闭手机布局：此 VS Code（{1}）改变了布局所依赖的结构，因此显示原版 VS Code。请在电脑上更新 handide，或在 handide 文件夹中运行 "npm run check"。',
		'trust.notice': '信任此文件夹后，视图切换、打开文件和智能体扩展才能工作。',
		'trust.manage': '管理信任',
		'settings.language': '语言',
		'settings.title': '设置',
		'devices.offline': '离线',
		'devices.switching': '正在打开 {1}…',
		'devices.unreachable': '{1} 离线。请在那台电脑上启动 handide。',
	},
};

function storedTermInput() {
	try {
		return localStorage.getItem('handide.termInput') !== '0';
	} catch {
		return true;
	}
}

function storedLang() {
	try {
		return localStorage.getItem('handide.lang');
	} catch {
		return null;
	}
}

let lang = STRINGS[storedLang()] ? storedLang() : 'en';

/** t('img.reference', relative) → this language's string with {1}, {2}, … put in. */
const t = (key, ...args) => {
	const raw = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
	return args.reduce((s, v, i) => s.split(`{${i + 1}}`).join(String(v)), raw);
};

/**
 * Strings built once at boot carry data-i18n* keys; screens rendered on demand call
 * t() instead. Called after a language switch so both kinds end up current.
 */
function applyI18n(root = document) {
	for (const e of root.querySelectorAll('[data-i18n]')) e.textContent = t(e.dataset.i18n);
	for (const e of root.querySelectorAll('[data-i18n-aria]')) e.setAttribute('aria-label', t(e.dataset.i18nAria));
	for (const e of root.querySelectorAll('[data-i18n-ph]')) e.placeholder = t(e.dataset.i18nPh);
	for (const e of root.querySelectorAll('[data-i18n-title]')) e.title = t(e.dataset.i18nTitle);
}


const KEY_DEFS = {
	menu: { icon: 'menu', menu: true },
	esc: { label: 'Esc', key: 'Escape', keyCode: 27 },
	tab: { label: '⇥', key: 'Tab', keyCode: 9 },
	left: { label: '←', key: 'ArrowLeft', keyCode: 37 },
	up: { label: '↑', key: 'ArrowUp', keyCode: 38 },
	down: { label: '↓', key: 'ArrowDown', keyCode: 40 },
	right: { label: '→', key: 'ArrowRight', keyCode: 39 },
	home: { label: 'Home', key: 'Home', keyCode: 36 },
	end: { label: 'End', key: 'End', keyCode: 35 },
	ctrl: { label: 'Ctrl', sticky: 'ctrlKey' },
	alt: { label: 'Alt', sticky: 'altKey' },
	shift: { label: 'Shift', sticky: 'shiftKey' },
	undo: { icon: 'discard', action: 'undo' },
	redo: { icon: 'redo', action: 'redo' },
	save: { icon: 'save', action: 'save' },
	find: { icon: 'search', action: 'find' },
	quickOpen: { icon: 'go-to-file', action: 'quickOpen' },
	palette: { icon: 'terminal-cmd', action: 'commandPalette' },
	input: { label: 'key.input', input: true },
	copy: { icon: 'copy', clipboard: 'copy' },
	paste: { icon: 'clippy', clipboard: 'paste' },
};

// Menu sheet tiles: the three drawers, then actions. `terminal` and `ai` toggle.
const MENU_DEFS = {
	editor: { icon: 'code', label: 'menu.editor', view: 'editor' },
	files: { icon: 'files', label: 'menu.files' },
	terminal: { icon: 'terminal', label: 'menu.terminal', view: 'terminalDock' },
	ai: { icon: 'extensions', label: 'menu.ai', view: 'ai' },
	quickOpen: { icon: 'go-to-file', label: 'menu.quickOpen', action: 'quickOpen' },
	palette: { icon: 'terminal-cmd', label: 'menu.palette', action: 'commandPalette' },
	save: { icon: 'save', label: 'menu.save', action: 'save' },
	undo: { icon: 'discard', label: 'menu.undo', action: 'undo' },
	redo: { icon: 'redo', label: 'menu.redo', action: 'redo' },
	find: { icon: 'search', label: 'menu.find', action: 'find' },
	extensions: { icon: 'extensions', label: 'menu.extensions', manage: true },
	// handremote's windows, widgets and tray (a separate project): shown only while it runs on the PC.
	pc: { icon: 'device-desktop', label: 'menu.pc', screen: true },
	camera: { icon: 'device-camera', label: 'menu.camera', camera: true },
	// handdroid's cloud Android device (a separate project), in the preview.
	droid: { icon: 'device-mobile', label: 'menu.droid', droid: true },
};
const DEFAULT_MENU = ['files', 'terminal', 'ai', 'quickOpen', 'palette', 'save', 'undo', 'redo'];

// What each view looks like, as the set of VS Code parts that must be visible.
const VIEW_PARTS = {
	editor: ['editor'],
	terminalDock: ['editor', 'panel'],
	ai: ['auxiliarybar'],
};

// The bar laid over the title strip of a drawer's part: [icon, label, action].
// `side` is where the drawer comes from, and so which way it closes. `agents`: the
// title picks which extension's views the drawer shows; their own title buttons stay visible.
const VIEW_BARS = {
	terminalDock: { part: 'panel', title: 'view.terminal', side: 'bottom', actions: [['clippy', 'action.paste', 'pasteTerminal'], ['add', 'action.newTerminal', 'newTerminal'], ['trash', 'action.killTerminal', 'killTerminal']] },
	ai: { part: 'auxiliarybar', title: 'view.ai', side: 'right', agents: true, actions: [['copy', 'action.copy', 'copy'], ['clippy', 'action.paste', 'paste'], ['file-media', 'action.gallery', 'gallery'], ['attach', 'action.attach', 'uploadImage'], ['mic', 'action.voice', 'voice']] },
};
// Bar actions the layer handles itself instead of a VS Code command.
const LAYER_ACTIONS = { voice: () => toggleVoice(), uploadImage: () => chooseFile(), gallery: () => openGallery(), copy: () => copySelection(), paste: () => pasteClipboard(), pasteTerminal: () => pasteToTerminal() };

const state = {
	config: null,
	commands: null,
	selectors: null,
	view: 'editor',
	titleActions: {}, // widest each view's own title buttons were seen, per `part:view` (placeViewbar)
	sticky: { ctrlKey: false, altKey: false, shiftKey: false },
	keysOn: false, // accessory keys: a text input has focus and the keyboard is up
	lastInput: null,
	termInput: storedTermInput(), // the terminal's input box (Korean and other composed text)
	bridge: false,
	folder: null, // { name, path }
	activePath: null,
	tree: new Map(), // dir path → { entries, open }
	picker: null, // { path, parent, entries } while choosing a folder
	info: null, // { path, data } a folder long-pressed in the drawer: its git remotes
	drawerOpen: false,
	menuOpen: false,
	viewbarFor: null,
	fab: loadFab(),
	networkOnline: true,
	agents: null,
	agentsLoading: null,
	managerStandalone: false,
	previewOpen: false, // a localhost page shown over the code view
	devices: null, // { current, devices: [{ id, name, online }] } when other PCs are set up
};

// ---------------------------------------------------------------- bridge + fs

async function api(path, { method = 'GET', body, signal, timeoutMs } = {}) {
	const controller = timeoutMs > 0 ? new AbortController() : null;
	const abort = () => controller.abort(signal.reason);
	let timer;
	if (controller) {
		if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
		timer = setTimeout(() => controller.abort(new DOMException('handide request timed out', 'TimeoutError')), timeoutMs);
	}
	try {
		const res = await fetch(path, {
			method,
			headers: { 'x-handide': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
			body: body ? JSON.stringify(body) : undefined,
			signal: controller?.signal || signal,
		});
		return await res.json();
	} finally { clearTimeout(timer); if (controller) signal?.removeEventListener('abort', abort); }
}

function chooseImage() {
	if (!state.bridge) return toast(t('img.needExt'));
	document.getElementById('hd-image-input')?.click();
}

/** The attach button: any file (an .ino sketch, a log, a PDF…), not only images. */
function chooseFile() {
	if (!state.bridge) return toast(t('img.needExt'));
	document.getElementById('hd-file-input')?.click();
}

const isImageName = (name) => /\.(png|jpe?g|gif|webp|heic|heif|bmp|avif)$/i.test(name || '');

async function uploadImage(file) {
	if (!file) return;
	if (file.size > 15 * 1024 * 1024) return toast(t('img.tooBig'));
	const image = !file.name || isImageName(file.name) || /^image\//.test(file.type);
	toast(t(image ? 'img.saving' : 'file.saving'));
	try {
		const data = await new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result).split(',')[1]);
			reader.onerror = () => reject(reader.error || new Error('read failed'));
			reader.readAsDataURL(file);
		});
		const saved = await bridgeCall('handide.upload', { name: file.name || 'screenshot.png', data });
		if (!saved?.relative) return toast(t('img.saveFailed'));
		gallery.items = null; // listed again on the next open
		useUpload(saved.relative, !image);
	} catch (err) {
		toast(t('img.failed', err.message));
	}
}

/**
 * Hands a saved upload's path to the agent: put straight into its input (VS Code's chat or
 * an extension agent's webview), with Copy on the alert for elsewhere; with no input in
 * sight, the alert offers the copy.
 */
function useUpload(relative, file = false) {
	const reference = t(file ? 'file.reference' : 'img.reference', relative);
	if (insertIntoAgent(reference)) {
		showAlert('hd-upload', t('upload.inserted'), {
			detail: relative, historyText: t('notifications.image'), duration: 8000,
			button: [t('action.copy'), () => copyText(reference, t('img.copied'))],
		});
	} else {
		showUploaded(relative, reference);
	}
}

// Extension agents (Claude Code, Codex, OpenCode…) draw their input inside a webview. handide
// serves the webview's pages from the editor's own address (proxy/webview.mjs), so the layer
// can reach into the one on screen and type there.
function webviewInput() {
	for (const host of document.querySelectorAll('iframe[src*="/webview/browser/pre/"]')) {
		const r = host.getBoundingClientRect();
		if (r.width < 40 || r.height < 40 || getComputedStyle(host).visibility === 'hidden') continue;
		let doc = null;
		try {
			doc = host.contentDocument;
		} catch {}
		if (!doc) continue;
		const docs = [doc];
		for (const inner of doc.querySelectorAll('iframe')) {
			try {
				if (inner.contentDocument) docs.push(inner.contentDocument);
			} catch {}
		}
		for (const d of docs) {
			const fields = [...d.querySelectorAll('textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""]')].filter(
				(f) => !f.disabled && !f.readOnly && f.getBoundingClientRect().width > 40,
			);
			if (fields.length) return fields.find((f) => f === d.activeElement) || fields[fields.length - 1];
		}
	}
	return null;
}

/** Text typed at the end of a webview's text box, so its own app (React…) sees an input. */
function typeInto(field, text) {
	const d = field.ownerDocument;
	field.focus({ preventScroll: true });
	if (field.tagName === 'TEXTAREA') field.setSelectionRange(field.value.length, field.value.length);
	else {
		const range = d.createRange();
		range.selectNodeContents(field);
		range.collapse(false);
		const sel = d.getSelection();
		sel.removeAllRanges();
		sel.addRange(range);
	}
	if (d.execCommand?.('insertText', false, text)) return;
	if (field.tagName === 'TEXTAREA') {
		const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
		setter ? setter.call(field, field.value + text) : (field.value += text);
	} else field.append(d.createTextNode(text));
	field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
}

/** Into the agent's input on screen (a space before it after other text); false when there is none. */
function insertIntoAgent(text) {
	const chat = document.querySelector(state.selectors.chatInput);
	if (chat?.getBoundingClientRect().width) {
		const before = chat.editContext ? chat.editContext.text.slice(0, chat.editContext.selectionStart) : chat.value?.slice(0, chat.selectionStart) ?? '';
		pasteInto(chat, before && !/\s$/.test(before) ? ` ${text}` : text);
		document.documentElement.dataset.hdLastInsert = `chat ${chat.tagName}.${chat.className}`;
		return true;
	}
	const field = webviewInput();
	document.documentElement.dataset.hdLastInsert = field ? `webview ${field.tagName}.${field.className}` : 'none';
	if (!field) return false;
	const current = field.tagName === 'TEXTAREA' ? field.value : field.textContent;
	typeInto(field, current && !/\s$/.test(current) ? ` ${text}` : text);
	return true;
}

// ---------------------------------------------------------------- upload gallery

// The images already in .handide/uploads, so one is picked again instead of re-uploaded.
// Each is fetched through the bridge only as its tile scrolls into view, one at a time.
const gallery = { items: null, urls: new Map(), blobs: new Map(), queue: [], loading: false, observer: null, viewing: null, selecting: false, selected: new Set(), query: '', favOnly: false, sort: (() => { try { return localStorage.getItem('handide.gallerySort') || 'new'; } catch { return 'new'; } })() };

async function openGallery() {
	if (!state.bridge) return toast(t('img.needExt'));
	const box = document.getElementById('hd-gallery');
	box.hidden = false;
	document.activeElement?.blur?.();
	if (!gallery.items) {
		box.querySelector('.hd-gallery-grid').replaceChildren(el('p', { class: 'hd-empty' }, '…'));
		const items = await bridgeCall('handide.uploads');
		if (!items) {
			box.querySelector('.hd-gallery-grid').replaceChildren(el('p', { class: 'hd-empty' }, t('gallery.failed')));
			return;
		}
		gallery.items = items;
	}
	renderGallery();
}

function closeGallery() {
	setSelecting(false, true);
	closeGalleryView();
	document.getElementById('hd-gallery').hidden = true;
	gallery.queue.length = 0;
}

const shownName = (name) => name.replace(/^\d{4}-\d\d-\d\dT[\d-]+Z-/, '');

/** The uploads the grid shows: matching the search, favorites only if asked, sorted (favorites first). */
function visibleUploads() {
	const q = gallery.query.trim().toLowerCase();
	const ext = (n) => (n.includes('.') ? n.split('.').pop().toLowerCase() : '');
	const by = {
		new: (a, b) => b.mtime - a.mtime,
		old: (a, b) => a.mtime - b.mtime,
		name: (a, b) => shownName(a.name).localeCompare(shownName(b.name), undefined, { numeric: true, sensitivity: 'base' }),
		size: (a, b) => b.size - a.size,
		type: (a, b) => ext(a.name).localeCompare(ext(b.name)) || b.mtime - a.mtime,
	}[gallery.sort] || ((a, b) => b.mtime - a.mtime);
	return (gallery.items || [])
		.filter((i) => (!q || shownName(i.name).toLowerCase().includes(q)) && (!gallery.favOnly || i.favorite))
		.sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || by(a, b));
}

function renderGallery() {
	renderGalleryBars();
	const grid = document.querySelector('#hd-gallery .hd-gallery-grid');
	gallery.observer?.disconnect();
	gallery.queue.length = 0;
	if (!gallery.items) return; // listed again on the next open (an upload came in)
	if (!gallery.items.length) return grid.replaceChildren(el('p', { class: 'hd-empty' }, t('gallery.empty')));
	const shown = visibleUploads();
	if (!shown.length) return grid.replaceChildren(el('p', { class: 'hd-empty' }, t('gallery.noMatch')));
	gallery.observer = new IntersectionObserver(
		(seen) => {
			for (const s of seen) {
				if (!s.isIntersecting) continue;
				gallery.observer.unobserve(s.target);
				gallery.queue.push(s.target);
			}
			loadThumbs();
		},
		{ root: grid, rootMargin: '200px' },
	);
	const when = new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
	grid.replaceChildren(
		...shown.map((item) => {
			const isFile = item.image === false;
			// A file (an .ino sketch, a log…): its name in place of a picture.
			const face = isFile
				? el('span', { class: 'hd-gallery-file' }, icon('file'), el('b', {}, shownName(item.name)))
				: el('img', { alt: item.name, draggable: 'false' });
			const url = isFile ? null : gallery.urls.get(item.name);
			if (url) face.src = url;
			const tile = el(
				'div',
				{ class: `hd-gallery-tile${gallery.selected.has(item.name) ? ' hd-selected' : ''}`, 'data-name': item.name },
				el(
					'button',
					{ class: 'hd-gallery-pick', type: 'button', 'aria-label': item.relative, onclick: () => (gallery.selecting ? toggleSelected(item) : viewGalleryItem(item)), onlongpress: () => (gallery.selecting || setSelecting(true), toggleSelected(item)) },
					face,
					el('small', {}, when.format(item.mtime)),
				),
				el('span', { class: 'hd-gallery-check', 'aria-hidden': 'true' }, icon('check')),
				// Top right: the star, a tap adds or removes the favorite.
				el('button', { class: `hd-gallery-fav${item.favorite ? ' on' : ''}`, type: 'button', 'aria-pressed': String(!!item.favorite), 'aria-label': t(item.favorite ? 'gallery.unfavorite' : 'gallery.favorite'), onclick: () => favoriteUploads([item], !item.favorite) }, icon(item.favorite ? 'star-full' : 'star-empty')),
				el('button', { class: 'hd-gallery-del', type: 'button', 'aria-label': t('aria.deleteImage'), onclick: () => deleteGalleryItem(item) }, icon('trash')),
			);
			if (!url && !isFile) gallery.observer.observe(tile);
			return tile;
		}),
	);
}

async function loadThumbs() {
	if (gallery.loading) return;
	gallery.loading = true;
	try {
		while (gallery.queue.length) {
			const tile = gallery.queue.shift();
			const url = await galleryUrl(tile.dataset.name);
			const img = tile.querySelector('img');
			if (url && img) img.src = url;
		}
	} finally {
		gallery.loading = false;
	}
}

/** A saved image as a blob: URL, read through the bridge once and kept. */
async function galleryUrl(name) {
	if (gallery.urls.has(name)) return gallery.urls.get(name);
	const file = await bridgeCall('handide.readUpload', { name });
	if (!file?.data) return undefined;
	if (gallery.urls.has(name)) return gallery.urls.get(name); // read twice at once
	const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
	const url = URL.createObjectURL(new Blob([bytes], { type: file.type }));
	gallery.urls.set(name, url);
	return url;
}

// One image full size: looked at again, and its path or the image itself copied again as
// often as needed (the upload pill copies only once). Long-press works on the image too.
async function viewGalleryItem(item) {
	const view = document.querySelector('#hd-gallery .hd-gallery-view');
	const img = view.querySelector('img');
	gallery.viewing = item;
	uploadFile(item).catch(() => {}); // ready for Share, which iOS allows only right in the tap
	view.querySelector('.hd-gallery-view-head small').textContent = item.relative;
	img.removeAttribute('src');
	img.alt = item.name;
	const isFile = item.image === false;
	view.classList.toggle('hd-gallery-view-file', isFile);
	paintGalleryView(item);
	view.hidden = false;
	if (isFile) return;
	const url = await galleryUrl(item.name);
	if (gallery.viewing === item && url) img.src = url;
}

function paintGalleryView(item) {
	const view = document.querySelector('#hd-gallery .hd-gallery-view');
	view.querySelector('.hd-gallery-view-head small').textContent = item.relative;
	view.querySelector('.hd-gallery-view-name').textContent = item.image === false ? shownName(item.name) : '';
	const fav = view.querySelector('[data-gallery-act="favorite"]');
	if (fav) {
		fav.replaceChildren(icon(item.favorite ? 'star-full' : 'star-empty'), el('span', {}, t(item.favorite ? 'gallery.unfavorite' : 'gallery.favorite')));
	}
}

function closeGalleryView() {
	gallery.viewing = null;
	const view = document.querySelector('#hd-gallery .hd-gallery-view');
	if (view) view.hidden = true;
}

function galleryAction(action) {
	const item = gallery.viewing;
	if (!item) return;
	const isFile = item.image === false;
	if (action === 'use') return closeGallery(), useUpload(item.relative, isFile);
	if (action === 'path') return copyText(t(isFile ? 'file.reference' : 'img.reference', item.relative), t('img.copied'));
	if (action === 'open') return closeGallery(), openFile(item.path);
	if (action === 'share') return shareUploads([item]);
	if (action === 'favorite') return favoriteUploads([item], !item.favorite);
	if (action === 'rename') return renameUploadItem(item);
	if (action === 'link') return linkUploads([item]);
	if (action === 'image') return copyGalleryImage(item);
	if (action === 'delete') return deleteGalleryItem(item);
}

// ---- several at once: select (the button, or a long press on a tile), then share, link,
// copy their paths, send them to the agent or delete them; or delete everything.
function setSelecting(on, quiet = false) {
	gallery.selecting = on;
	gallery.selected.clear();
	document.getElementById('hd-gallery')?.classList.toggle('hd-selecting', on);
	if (!quiet) renderGallery();
}

function toggleSelected(item) {
	if (gallery.selected.has(item.name)) gallery.selected.delete(item.name);
	else {
		gallery.selected.add(item.name);
		uploadFile(item).catch(() => {}); // read ahead for Share
	}
	document.querySelector(`#hd-gallery .hd-gallery-tile[data-name="${CSS.escape(item.name)}"]`)?.classList.toggle('hd-selected', gallery.selected.has(item.name));
	renderGalleryBars();
}

const selectedItems = () => (gallery.items || []).filter((i) => gallery.selected.has(i.name));

function renderGalleryBars() {
	const box = document.getElementById('hd-gallery');
	if (!box) return;
	const head = box.querySelector('.hd-gallery-head');
	const count = gallery.items?.length || 0;
	const btn = (iconName, label, act, onclick) => el('button', { class: 'hd-icon-btn', type: 'button', 'aria-label': label, title: label, 'data-gallery-head': act, onclick }, icon(iconName));
	const text = (label, act, onclick) => el('button', { class: 'hd-gallery-text-btn', type: 'button', 'data-gallery-head': act, onclick }, label);
	if (gallery.selecting) {
		const all = visibleUploads().length > 0 && visibleUploads().every((i) => gallery.selected.has(i.name));
		head.replaceChildren(
			text(t('action.cancel'), 'cancel', () => setSelecting(false)),
			el('strong', {}, t('gallery.selected', gallery.selected.size)),
			text(all ? t('action.cancel') : t('gallery.selectAll'), 'all', () => {
				if (all) gallery.selected.clear();
				else for (const i of visibleUploads()) gallery.selected.add(i.name), uploadFile(i).catch(() => {});
				renderGallery();
			}),
		);
	} else {
		head.replaceChildren(
			btn('close', t('aria.close'), 'close', closeGallery),
			el('strong', {}, t('action.gallery')),
			count ? text(t('gallery.select'), 'select', () => setSelecting(true)) : null,
			count ? btn('clear-all', t('gallery.deleteAll'), 'deleteAll', deleteAllUploads) : null,
			btn('add', t('action.attach'), 'add', () => (closeGallery(), chooseFile())),
		);
	}
	let tools = box.querySelector('.hd-gallery-tools');
	if (!tools) {
		const search = el('input', { type: 'search', class: 'hd-gallery-search', placeholder: t('gallery.search'), 'aria-label': t('gallery.search'), enterkeyhint: 'search' });
		search.addEventListener('input', () => ((gallery.query = search.value), renderGallery()));
		const sort = el('select', { class: 'hd-gallery-sort', 'aria-label': t('gallery.sortNew') }, ...[['new', 'gallery.sortNew'], ['old', 'gallery.sortOld'], ['name', 'gallery.sortName'], ['size', 'gallery.sortSize'], ['type', 'gallery.sortType']].map(([v, k]) => el('option', { value: v }, t(k))));
		sort.value = gallery.sort;
		sort.addEventListener('change', () => {
			gallery.sort = sort.value;
			try {
				localStorage.setItem('handide.gallerySort', sort.value);
			} catch {}
			renderGallery();
		});
		const fav = el('button', { type: 'button', class: 'hd-icon-btn hd-gallery-favonly', 'aria-label': t('gallery.favOnly'), title: t('gallery.favOnly'), 'aria-pressed': 'false', onclick: () => ((gallery.favOnly = !gallery.favOnly), renderGallery()) });
		tools = el('div', { class: 'hd-gallery-tools' }, search, sort, fav);
		head.after(tools);
	}
	const favBtn = tools.querySelector('.hd-gallery-favonly');
	favBtn.replaceChildren(icon(gallery.favOnly ? 'star-full' : 'star-empty'));
	favBtn.setAttribute('aria-pressed', String(gallery.favOnly));
	tools.hidden = !count;
	let bar = box.querySelector('.hd-gallery-bar');
	if (!bar) {
		bar = el('div', { class: 'hd-gallery-bar' });
		box.querySelector('.hd-gallery-grid').after(bar);
	}
	const none = !gallery.selected.size;
	const act = (iconName, key, name, onclick) => el('button', { type: 'button', 'data-gallery-bar': name, disabled: none, onclick: () => onclick(selectedItems()) }, icon(iconName), el('span', {}, t(key)));
	bar.hidden = !gallery.selecting;
	bar.replaceChildren(
		act('export', 'gallery.share', 'share', shareUploads),
		act('link', 'gallery.link', 'link', linkUploads),
		act('copy', 'gallery.copyPath', 'copy', (items) => copyText(items.map(referenceOf).join('\n'), t('img.copied'))),
		act('star-empty', 'gallery.favorite', 'favorite', (items) => favoriteUploads(items, !items.every((i) => i.favorite))),
		act('send', 'gallery.use', 'use', (items) => (closeGallery(), useUploads(items))),
		act('trash', 'aria.deleteImage', 'delete', deleteUploads),
	);
}

/** Stars on or off for these uploads (kept on the PC, the same on every phone). */
async function favoriteUploads(items, on) {
	if (!items.length) return;
	const ok = await bridgeCall('handide.favoriteUploads', { names: items.map((i) => i.name), on });
	if (!ok) return toast(t('img.saveFailed'));
	for (const i of items) i.favorite = on;
	renderGallery();
	if (gallery.viewing && items.includes(gallery.viewing)) paintGalleryView(gallery.viewing);
}

/** A new name, asked for with the current one filled in; the saved-at stamp stays in front. */
async function renameUploadItem(item) {
	const to = prompt(t('gallery.renameAsk'), shownName(item.name));
	if (!to || !to.trim() || to.trim() === shownName(item.name)) return;
	const r = await bridgeCall('handide.renameUpload', { name: item.name, to: to.trim() });
	if (!r?.name) return toast(t('img.saveFailed'));
	for (const map of [gallery.urls, gallery.blobs]) {
		if (map.has(item.name)) map.set(r.name, map.get(item.name)), map.delete(item.name);
	}
	gallery.blobs.delete(r.name); // the shared copy carries the old name
	Object.assign(item, { name: r.name, relative: r.relative, path: r.path });
	renderGallery();
	if (gallery.viewing === item) paintGalleryView(item);
	toast(t('gallery.renamed'));
}

const referenceOf = (item) => t(item.image === false ? 'file.reference' : 'img.reference', item.relative);

/** Several into the agent's input at once, one path per line; else the copy alert. */
function useUploads(items) {
	if (items.length === 1) return useUpload(items[0].relative, items[0].image === false);
	const text = items.map(referenceOf).join('\n');
	if (insertIntoAgent(text)) showAlert('hd-upload', t('upload.inserted'), { detail: `${items.length}`, historyText: t('notifications.image'), duration: 8000, button: [t('action.copy'), () => copyText(text, t('img.copied'))] });
	else showUploaded(`${items.length}`, text);
}

async function removeUploads(items) {
	let done = 0;
	for (const item of items) {
		if (!(await bridgeCall('handide.deleteUpload', { name: item.name }))) continue;
		done++;
		const url = gallery.urls.get(item.name);
		if (url) URL.revokeObjectURL(url);
		gallery.urls.delete(item.name);
		gallery.blobs.delete(item.name);
	}
	const gone = new Set(items.map((i) => i.name));
	gallery.items = (gallery.items || []).filter((i) => !gone.has(i.name));
	setSelecting(false, true);
	closeGalleryView();
	renderGallery();
	toast(t('gallery.deletedN', done));
}

function deleteUploads(items) {
	if (items.length && confirm(t('gallery.deleteSome', items.length))) removeUploads(items);
}

function deleteAllUploads() {
	const all = gallery.items || [];
	if (all.length && confirm(t('gallery.deleteAllAsk', all.length))) removeUploads(all);
}

/** An upload as a File (read through the bridge once and kept), for the share sheet. */
async function uploadFile(item) {
	if (gallery.blobs.has(item.name)) return gallery.blobs.get(item.name);
	const r = await bridgeCall('handide.readUpload', { name: item.name });
	if (!r?.data) throw new Error('read failed');
	const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
	const file = new File([bytes], item.name.replace(/^\d{4}-\d\d-\d\dT[\d-]+Z-/, ''), { type: r.type || 'application/octet-stream' });
	gallery.blobs.set(item.name, file);
	return file;
}

/**
 * The phone's own share sheet: AirDrop or Bluetooth to a device nearby, messengers, mail…
 * The files are read ahead when picked, since iOS lets a page open it only right in the
 * tap; when they were not ready yet, the second tap shares them.
 */
async function shareUploads(items) {
	if (!items.length) return;
	const ready = items.every((i) => gallery.blobs.has(i.name));
	let files;
	try {
		files = ready ? items.map((i) => gallery.blobs.get(i.name)) : await Promise.all(items.map(uploadFile));
	} catch {
		return toast(t('img.saveFailed'));
	}
	if (!navigator.canShare?.({ files })) return linkUploads(items); // no file sharing here: a link instead
	try {
		await navigator.share({ files });
	} catch (err) {
		if (err?.name === 'NotAllowedError' && !ready) toast(t('share.again'));
		else if (err?.name !== 'AbortError') toast(err?.message || String(err));
	}
}

/** A link for others (24 hours, these files only), with its QR code to scan. */
function linkUploads(items) {
	if (items.length) linkPaths(items.map((i) => i.path));
}

/**
 * A link to files of this PC, with its QR code; with ios, an install link for one .ipa
 * (proxy/filelink.mjs: its page has iOS's Install button).
 */
async function linkPaths(paths, ios = false) {
	const r = await api(`${BASE}filelink`, { method: 'POST', body: { paths, ios } }).catch((err) => ({ ok: false, error: err.message }));
	if (!r?.ok) return toast(r?.code === 'https' ? t('file.iosHttps') : r?.code === 'bad-ipa' ? t('file.iosBad', r.error) : t('share.failed'));
	const until = new Date(r.expires).toLocaleString(lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
	const qr = el('div', { class: 'hd-share-qr' });
	qr.innerHTML = r.qr; // an SVG made by the PC (qrcode), not page text
	let close = () => {};
	close = showNotice(
		el('strong', {}, r.ios ? t('file.iosInstall') : t('gallery.link')),
		r.ios ? el('p', { class: 'hd-share-app' }, `${r.ios.title} · ${r.ios.version}`) : null,
		qr,
		el('code', { class: 'hd-share-url' }, r.url),
		el('small', {}, t('share.until', until)),
		el(
			'div',
			{ class: 'hd-sheet-actions' },
			r.ios ? el('a', { class: 'hd-share-page', 'data-share': 'page', href: r.url, target: '_blank', rel: 'noopener' }, t('file.openPage')) : null,
			el('button', { type: 'button', 'data-share': 'copy', onclick: () => copyText(r.url, t('share.linkCopied')) }, t('share.copyLink')),
			navigator.share ? el('button', { type: 'button', 'data-share': 'send', onclick: () => navigator.share({ url: r.url }).catch(() => {}) }, t('gallery.share')) : null,
			el('button', { type: 'button', class: 'hd-notice-open', onclick: () => close() }, t('action.ok')),
		),
	);
	document.getElementById('hd-notice')?.setAttribute('data-share', '');
}

/** Copies text during the tap (iOS allows it only then); else offers it in the input sheet. */
async function copyText(text, done) {
	try {
		await navigator.clipboard.writeText(text);
		toast(done);
	} catch {
		openInputSheet();
		const box = document.querySelector('#hd-sheet textarea, #hd-sheet input');
		if (box) box.value = text;
	}
}

// Browsers take only PNG images on the clipboard, so other types are redrawn as PNG. The
// write starts during the tap with the PNG still to come, which is what iOS asks for.
async function copyGalleryImage(item) {
	try {
		const png = galleryUrl(item.name).then(pngBlob);
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
		toast(t('gallery.imageCopied'));
	} catch {
		toast(t('gallery.copyFailed'));
	}
}

async function pngBlob(url) {
	if (!url) throw new Error('not loaded');
	const blob = await fetch(url).then((r) => r.blob());
	if (blob.type === 'image/png') return blob;
	const bitmap = await createImageBitmap(blob);
	const canvas = document.createElement('canvas');
	canvas.width = bitmap.width;
	canvas.height = bitmap.height;
	canvas.getContext('2d').drawImage(bitmap, 0, 0);
	bitmap.close();
	return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('png'))), 'image/png'));
}

async function deleteGalleryItem(item) {
	if (!confirm(t('gallery.delete'))) return;
	if (!(await bridgeCall('handide.deleteUpload', { name: item.name }))) return toast(t('img.saveFailed'));
	const url = gallery.urls.get(item.name);
	if (url) URL.revokeObjectURL(url);
	gallery.urls.delete(item.name);
	gallery.items = gallery.items.filter((i) => i.name !== item.name);
	if (gallery.viewing === item) closeGalleryView();
	renderGallery();
	toast(t('gallery.deleted'));
}

// Extension agents draw their input inside a webview the layer cannot type into. iOS only
// lets a page write the clipboard during a tap, and the upload has awaited by now, so the
// a short-lived alert offers a tap to copy it; the gallery also keeps the image.
function showUploaded(relative, reference) {
	showAlert('hd-upload', t('img.tapToCopy'), {
		detail: relative, historyText: t('notifications.image'), duration: 10_000,
		action: () => copyText(reference, t('img.copied')),
	});
}

/** Runs a VS Code command with arguments through the companion extension. */
async function bridgeCall(command, ...args) {
	return bridgeCallWith({}, command, ...args);
}

/** bridgeCall with options: {timeoutMs} for slow commands (the proxy's default is 20s). */
async function bridgeCallWith({ timeoutMs, signal, requestTimeoutMs }, command, ...args) {
	try {
		const serverWait = Math.min(Math.max(Number(timeoutMs) || 20_000, 1000), 300_000);
		const r = await api(`${BASE}bridge/call`, { method: 'POST', body: { command, args, timeoutMs }, signal, timeoutMs: requestTimeoutMs ?? serverWait + 5000 });
		if (!r.ok) throw new Error(r.error);
		state.bridge = true;
		return r.result;
	} catch (err) {
		if (!signal?.aborted) console.warn(`[handide] ${command}: ${err.message}`);
		return undefined;
	}
}

async function waitForBridge() {
	const deadline = Date.now() + 60_000;
	for (let attempt = 0; Date.now() < deadline; attempt++) {
		const s = await api(`${BASE}bridge/status`, { timeoutMs: 4000 }).catch(() => ({}));
		if (s.connected) return (state.bridge = true);
		// Discover a newly activated host promptly, then back off for slow starts.
		await new Promise((r) => setTimeout(r, Math.min(1500, 250 * 2 ** Math.min(attempt, 3), Math.max(0, deadline - Date.now()))));
	}
	return false;
}

async function startCompanionUi() {
	loadAgents();
	// The page already identifies its workspace. Restore its saved agent/terminal
	// before a slow filesystem request; polling fills the drawer independently.
	if (state.folder) restoreView();
	startStatePolling();
	installLinkDropPreview();
	if (!state.viewRestored) {
		await refreshState();
		restoreView();
	}
}

let stateRefresh = null;
let stateView = null;
function cancelStateRefresh() {
	const pending = stateRefresh;
	stateRefresh = null;
	if (pending) { clearTimeout(pending.timer); pending.controller.abort(); }
}
function refreshState() {
	if (document.hidden) return Promise.resolve();
	if (stateRefresh) return stateRefresh.promise;
	const pending = { controller: new AbortController(), promise: null, timer: null };
	stateRefresh = pending;
	pending.timer = setTimeout(() => pending.controller.abort(new DOMException('State refresh timed out', 'TimeoutError')), 8000);
	pending.promise = (async () => {
		const signal = pending.controller.signal;
		const s = await bridgeCallWith({ timeoutMs: 5000, requestTimeoutMs: 8000, signal }, 'handide.state');
		if (!s || signal.aborted || document.hidden) return;
		state.hostId = s.hostId ?? null;
		finishHostRestart(state.hostId);
		if (state.editorReveal !== undefined && s.editorReveal !== state.editorReveal) {
			state.previewOpen = false;
			showView('editor');
		}
		state.editorReveal = s.editorReveal;
		const folder = s.folders?.[0] ?? null;
		const changed = folder?.path !== state.folder?.path;
		state.folder = folder;
		state.activePath = s.active?.path ?? null;
		if (changed) state.tree.clear();
		// A cancelled directory load has no cache entry; retry on the next refresh.
		const loadRoot = folder && !state.tree.has(folder.path);
		if (loadRoot) await loadDir(folder.path, true, { signal });
		if (signal.aborted || document.hidden) return;
		const view = JSON.stringify([folder?.path, folder?.name, state.activePath, state.bridge]);
		// State still polls promptly for editor changes; unchanged replies must not
		// rebuild the entire file tree or trigger downstream DOM observers.
		if (loadRoot || view !== stateView) {
			renderDrawer();
			renderMenuHead();
			stateView = view;
		}
	})().finally(() => {
		clearTimeout(pending.timer);
		if (stateRefresh === pending) stateRefresh = null;
	});
	return pending.promise;
}

let stopStatePolling = null;
function startStatePolling() {
	stopStatePolling?.();
	let timer, active = true, generation = 0;
	const poll = () => {
		clearTimeout(timer);
		if (!active || document.hidden) return;
		const current = ++generation;
		Promise.resolve(state.drawerOpen ? undefined : refreshState()).catch((err) => console.warn(`[handide] state refresh: ${err.message}`)).finally(() => {
			if (active && current === generation && !document.hidden) timer = setTimeout(poll, 1000);
		});
	};
	const pause = () => { generation++; clearTimeout(timer); cancelStateRefresh(); };
	const visibility = () => document.hidden ? pause() : poll();
	document.addEventListener('visibilitychange', visibility);
	window.addEventListener('pagehide', pause);
	window.addEventListener('pageshow', visibility);
	const stop = () => {
		active = false; pause();
		document.removeEventListener('visibilitychange', visibility);
		window.removeEventListener('pagehide', pause);
		window.removeEventListener('pageshow', visibility);
		if (stopStatePolling === stop) stopStatePolling = null;
	};
	stopStatePolling = stop;
	poll();
	return stop;
}

/**
 * The open folder as the page itself knows it: ?folder= after a folder switch,
 * otherwise the workbench configuration VS Code embeds in the page. Lets the drawer
 * work before (or without) the companion extension.
 */
function pageFolder() {
	let p = new URLSearchParams(location.search).get('folder');
	if (!p) {
		try {
			p = JSON.parse(document.getElementById('vscode-workbench-web-configuration').dataset.settings).folderUri?.path;
		} catch {
			// no configuration: nothing to show yet
		}
	}
	if (!p) return null;
	p = decodeURIComponent(p);
	if (/^\/[a-zA-Z]:/.test(p)) p = p.slice(1).replaceAll('/', '\\'); // "/c:/Users/x" → "c:\Users\x"
	return { name: p.split(/[\\/]/).filter(Boolean).pop() ?? p, path: p };
}

async function loadDir(path, open, { signal } = {}) {
	const r = await api(`${BASE}fs?path=${encodeURIComponent(path)}`, { signal }).catch(() => null);
	if (!r?.ok || signal?.aborted) return;
	state.tree.set(path, { entries: r.entries, open: open ?? state.tree.get(path)?.open ?? false });
}

// ---------------------------------------------------------------- keys → VS Code

function keyCodeOf(key) {
	if (/^F\d+$/.test(key)) return 111 + Number(key.slice(1));
	if (key.length === 1) return key.toUpperCase().charCodeAt(0);
	return 0;
}

/** Sends a synthetic keydown that VS Code's keybinding service resolves like a real one. */
function sendKey({ key, keyCode = keyCodeOf(key), code = key, ctrlKey = false, altKey = false, shiftKey = false, metaKey = false, target }) {
	const el = target || focusTarget();
	for (const type of ['keydown', 'keyup']) {
		const e = new KeyboardEvent(type, { key, code, ctrlKey, altKey, shiftKey, metaKey, bubbles: true, cancelable: true });
		Object.defineProperty(e, 'keyCode', { get: () => keyCode });
		Object.defineProperty(e, 'which', { get: () => keyCode });
		el.dispatchEvent(e);
	}
}

const LAYER_UI = '#hd-root, #hd-fab, #hd-menu, #hd-drawer, #hd-viewbar';

function focusTarget() {
	const active = document.activeElement;
	if (active && active !== document.body && !active.closest(LAYER_UI)) return active;
	if (state.lastInput?.isConnected) return state.lastInput;
	return document.querySelector(state.selectors.workbench) || document.body;
}

function chord(key) {
	const [ctrl, alt, shift] = ['ctrl', 'alt', 'shift'].map((m) => state.commands.modifiers.includes(m));
	sendKey({ key, ctrlKey: ctrl, altKey: alt, shiftKey: shift });
}

// Fallback when the companion extension can't be used (companion.mode = "builtin"):
// VS Code's own default shortcuts. Areas open, but not in the phone layout.
const APPLE = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
const k = (key, code, keyCode, mods) => ({ key, code, keyCode, ...mods });
const MOD = APPLE ? { metaKey: true } : { ctrlKey: true };
const BUILTIN_VIEWS = {
	editor: k('1', 'Digit1', 49, MOD),
	terminalDock: k('`', 'Backquote', 192, { ctrlKey: true }),
	ai: APPLE ? k('I', 'KeyI', 73, { ctrlKey: true, metaKey: true }) : k('I', 'KeyI', 73, { ctrlKey: true, altKey: true }),
};
const BUILTIN_ACTIONS = {
	quickOpen: k('P', 'KeyP', 80, MOD),
	commandPalette: k('P', 'KeyP', 80, { ...MOD, shiftKey: true }),
	save: k('S', 'KeyS', 83, MOD),
	undo: k('Z', 'KeyZ', 90, MOD),
	redo: APPLE ? k('Z', 'KeyZ', 90, { metaKey: true, shiftKey: true }) : k('Y', 'KeyY', 89, { ctrlKey: true }),
	find: k('F', 'KeyF', 70, MOD),
	newTerminal: k('`', 'Backquote', 192, { ctrlKey: true, shiftKey: true }),
};
// VS Code's default toggles, which work even in Restricted Mode (companion off).
// Toggles: sent only for a part the DOM shows as open.
const CLOSE_PART_KEYS = {
	sidebar: k('B', 'KeyB', 66, MOD),
	auxiliarybar: k('B', 'KeyB', 66, { ...MOD, altKey: true }),
	panel: k('J', 'KeyJ', 74, MOD),
};
const builtin = () => state.config.companion?.mode === 'builtin';

function runAction(name) {
	if (builtin()) {
		if (BUILTIN_ACTIONS[name]) sendKey(BUILTIN_ACTIONS[name]);
		return;
	}
	const action = state.commands.actions[name];
	if (!action) return;
	if (state.bridge) bridgeCall(action.command);
	else if (action.key) chord(action.key);
}

// ---------------------------------------------------------------- views

function visiblePart(name) {
	const el = document.querySelector(state.selectors.parts[name]);
	if (!el) return false;
	const r = el.getBoundingClientRect();
	return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none';
}
const visibleParts = () => Object.keys(state.selectors.parts).filter(visiblePart);

// The drawer last shown (code, terminal or the AI drawer) comes back when the page loads
// again: after the phone dropped it in the background, a reconnect, or a visit to another
// PC and back. VS Code restores the open files and terminals itself, and the companion
// the extension last shown in the AI drawer; only the layer always started on the code.
// Kept per address (each PC has its own) and per folder (a relayed PC shares the address).
const viewKey = () => `handide.view:${state.folder?.path ?? ''}`;

function savedView() {
	try {
		const view = localStorage.getItem(viewKey());
		return VIEW_PARTS[view] ? view : 'editor';
	} catch {
		return 'editor'; // storage blocked (private browsing)
	}
}

/** Saved on every render, but only once the saved view is shown: the first renders would replace it. */
function rememberView() {
	if (!state.viewRestored) return;
	try {
		localStorage.setItem(viewKey(), state.view);
	} catch {}
}

function restoreView() {
	state.viewRestored = true;
	const agent = state.restartedAgent;
	state.restartedAgent = null;
	showView(agent ? 'ai' : savedView(), agent);
}

// VS Code restores desktop-sized parts before the companion can maximize one.
// Keep that intermediate layout behind a startup screen until geometry is correct.
let startupTimer = 0;
function startStartupScreen() {
	clearTimeout(startupTimer);
	state.startingLayout = true;
	if (!document.getElementById('hd-startup')) {
		document.body.append(el('div', { id: 'hd-startup', role: 'status', 'aria-live': 'polite' },
			el('span', { class: 'hd-startup-spinner', 'aria-hidden': 'true' }),
			el('span', {}, t('startup.loading'))));
	}
	const check = () => {
		if (!document.documentElement.classList.contains('hd-mobile')) {
			state.startingLayout = false;
			document.getElementById('hd-startup')?.remove();
			return;
		}
		const want = VIEW_PARTS[state.view];
		if (state.viewRestored && want) {
			const shown = visibleParts();
			const width = document.querySelector(state.selectors.workbench)?.getBoundingClientRect().width || innerWidth;
			const full = want.length === shown.length && want.every((part) =>
				shown.includes(part) && document.querySelector(state.selectors.parts[part]).getBoundingClientRect().width >= width - 2);
			if (full) {
				state.startingLayout = false;
				document.getElementById('hd-startup')?.remove();
				return;
			}
		}
		startupTimer = setTimeout(check, 100);
	};
	startupTimer = setTimeout(check, 0);
}

function showView(view, agent) {
	state.view = view;
	// While VS Code carries out the switch, the layout is in between: don't let
	// syncViewFromLayout read that as the user closing something.
	state.settlingUntil = Date.now() + 4500;
	closeDrawer();
	closeMenu();
	render();
	if (builtin()) {
		// Ctrl+` toggles the terminal: pressing it again while it is open would close it.
		const terminalAlreadyOpen = view === 'terminalDock' && visiblePart('panel');
		if (BUILTIN_VIEWS[view] && !terminalAlreadyOpen) sendKey(BUILTIN_VIEWS[view]);
		return;
	}
	if (state.bridge) bridgeCall('handide.view', { view, ...(agent ? { agent } : {}) });
	else if (state.commands.tabs[view]) chord(state.commands.tabs[view]);
	settleView(view);
	if (view === 'editor') setTimeout(() => focusTarget().focus?.(), 200);
}

// The extension opens the right areas with idempotent commands. Whether the panel
// fills the screen is a toggle only the DOM reveals, so the layer finishes the job:
// it toggles "maximize panel" only when the panel is open but the layout is wrong,
// and never again until the layout visibly changed (so it can't undo its own toggle).
function settleView(view) {
	const want = VIEW_PARTS[view];
	if (!want) return;
	const started = Date.now();
	let resent = false;
	let toggledAt = 0;
	let layoutAtToggle = '';
	const tick = () => {
		if (state.view !== view || Date.now() - started > 4000) return;
		const shown = visibleParts();
		const key = shown.join(',');
		if (want.length === shown.length && want.every((p) => shown.includes(p))) {
			state.settlingUntil = 0; // done
			return;
		}
		if (want.includes('panel') && shown.includes('panel')) {
			const needMax = !want.includes('editor') && shown.includes('editor');
			const needRestore = want.includes('editor') && !shown.includes('editor');
			if ((needMax || needRestore) && (!toggledAt || (key !== layoutAtToggle && Date.now() - toggledAt > 600))) {
				toggledAt = Date.now();
				layoutAtToggle = key;
				runAction('toggleMaximizedPanel');
			}
		} else if (!resent && Date.now() - started > 1200) {
			resent = true;
			if (state.bridge) bridgeCall('handide.view', { view });
			else if (state.commands.tabs[view]) chord(state.commands.tabs[view]);
		}
		setTimeout(tick, 300);
	};
	setTimeout(tick, 300);
}

/**
 * Keeps the screen to the code plus at most the drawer the user opened, whatever VS Code
 * does by itself: it restores its saved layout (side bar, panel and chat side by side)
 * when the folder is trusted, and extensions reveal their views. A drawer VS Code
 * closed is followed; anything VS Code opened is closed again.
 */
let lastEnforced = 0;
let recheck = 0;
/** Looks again once a pause is over, even if nothing in the DOM changes by then. */
function syncLater(at) {
	clearTimeout(recheck);
	recheck = setTimeout(syncViewFromLayout, Math.max(0, at - Date.now()) + 50);
}
function syncViewFromLayout() {
	if (Date.now() < (state.settlingUntil || 0)) return syncLater(state.settlingUntil);
	const shown = visibleParts();
	let view = state.view;
	// A file/image opened by an extension restores the editor beside its maximized
	// sidebar. Follow that reveal instead of maximizing the chat over the new page.
	// This also works with a companion that predates the editorReveal notification.
	if (view === 'ai' && shown.includes('editor') && shown.includes('auxiliarybar')) {
		return showView(state.startingLayout ? 'ai' : 'editor');
	}
	if (view === 'terminalDock' && !shown.includes('panel') && shown.includes('editor')) view = 'editor';
	if (view === 'ai' && !shown.includes('auxiliarybar') && shown.includes('editor')) view = 'editor';
	const stray = shown.filter((p) => !VIEW_PARTS[view].includes(p) && CLOSE_PART_KEYS[p]);
	if (view !== state.view) {
		state.view = view;
		render();
	}
	if (!stray.length) return;
	if (Date.now() - lastEnforced < 3000) return syncLater(lastEnforced + 3000);
	// Not while the user is in quick open or a dialog: the keys would take their focus.
	const busy = [state.selectors.quickInput, state.selectors.dialog].some((s) => document.querySelector(s)?.getBoundingClientRect().height > 0);
	if (busy) return syncLater(Date.now() + 1000);
	lastEnforced = Date.now();
	syncLater(lastEnforced + 3000); // confirm it worked
	if (state.bridge && !builtin()) return showView(view);
	// No companion (Restricted Mode, or builtin mode): close them with VS Code's own keys.
	for (const part of stray) sendKey({ ...CLOSE_PART_KEYS[part], target: document.querySelector(state.selectors.workbench) });
}

// The phone as the PC's webcam (layer/camera.js, loaded on first use).
function openCameraScreen() {
	import('./camera.js').then((m) => m.openCamera({ t, icon, el }), (err) => console.warn('[handide] camera: ' + err.message));
}

function pressMenu(name) {
	const def = MENU_DEFS[name];
	closeMenu();
	if (name === 'files') return openDrawer();
	if (def.manage) return openExtensionManager();
	if (def.screen) return openScreen();
	if (def.camera) return openCameraScreen();
	if (def.droid) return showPreview(`${location.origin}${BASE}droid/`);
	if (def.view) return showView(state.view === def.view ? 'editor' : def.view);
	if (def.action) runAction(def.action);
}

// ---------------------------------------------------------------- sticky modifiers

function consumeSticky() {
	const mods = { ...state.sticky };
	state.sticky = { ctrlKey: false, altKey: false, shiftKey: false };
	render();
	return mods;
}

const anySticky = () => state.sticky.ctrlKey || state.sticky.altKey || state.sticky.shiftKey;

// Soft keyboards report keyCode 229 for letters, so sticky Ctrl/Alt is applied at
// the `beforeinput` stage: the typed character becomes a chord instead of text.
function onBeforeInput(e) {
	if (!anySticky() || e.inputType !== 'insertText' || !e.data || e.data.length !== 1) return;
	e.preventDefault();
	e.stopImmediatePropagation();
	const mods = consumeSticky();
	const ch = e.data;
	if (e.target.id === 'hd-term-text') return flushTermInput(termChord(ch, mods));
	sendKey({ key: ch.toLowerCase(), code: `Key${ch.toUpperCase()}`, keyCode: keyCodeOf(ch), ...mods, target: e.target });
}

// ---------------------------------------------------------------- terminal input box

// Phones compose Korean (and Japanese, Chinese…) in a way the terminal's own hidden
// textarea (xterm.js) loses. While the terminal drawer is open, typing goes to a plain
// input box instead; Enter sends the finished line to the shell with VS Code's
// "send sequence", the same path the input sheet uses. The accessory keys (Esc, Tab,
// arrows, Ctrl chords) go to the shell directly, after whatever the box holds.
const TERM_KEYS = { Escape: '\x1b', Tab: '\t', ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D', Home: '\x1b[H', End: '\x1b[F' };

const termInputUsable = () => state.bridge && state.view === 'terminalDock';
const termInputShown = () => termInputUsable() && state.termInput;
const termInputFocused = () => document.activeElement?.id === 'hd-term-text';

function buildTermInput() {
	// A textarea, so the keyboard's return key starts a new line; the send button (or
	// Ctrl/Cmd+Enter on a hardware keyboard) runs it.
	const input = el('textarea', {
		id: 'hd-term-text',
		rows: '1',
		autocomplete: 'off',
		autocapitalize: 'off',
		autocorrect: 'off',
		spellcheck: 'false',
		enterkeyhint: 'enter',
		placeholder: t('term.placeholder'),
		'data-i18n-ph': 'term.placeholder',
	});
	input.addEventListener('input', () => fitTermInput(input));
	input.addEventListener('keydown', (e) => {
		// keyCode 229: the Enter (or Backspace) that only finishes composing a syllable.
		if (e.isComposing || e.keyCode === 229) return;
		if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			flushTermInput('\r');
		} else if (e.key === 'Backspace' && !input.value) {
			e.preventDefault();
			sendToTerminal('\x7f'); // empty box: erase in the shell's own line
		}
	});
	const send = button({ class: 'hd-term-send', 'aria-label': t('term.send'), 'data-i18n-aria': 'term.send' }, icon('send'), () => flushTermInput('\r'));
	return el('form', { id: 'hd-term-input', hidden: true, onsubmit: (e) => e.preventDefault() }, input, send);
}

function sendToTerminal(text) {
	return bridgeCall('workbench.action.terminal.sendSequence', { text });
}

/** Grows the box with its lines, up to five; past that it scrolls. */
function fitTermInput(input) {
	input.style.height = '';
	input.style.height = `${Math.min(input.scrollHeight + 2, 128)}px`;
}

/**
 * Sends what the box holds, then `after` (Enter, a key's sequence…), and empties the box.
 * Lines inside it go as LF (Ctrl+J): a new line in Claude Code's prompt, the next command in a shell.
 */
function flushTermInput(after = '') {
	const input = document.getElementById('hd-term-text');
	const text = input.value.replace(/\r\n?/g, '\n') + after;
	input.value = '';
	fitTermInput(input);
	if (text) sendToTerminal(text);
}

// Ctrl+C → \x03 and so on; Alt prefixes Esc, as terminals do.
function termChord(ch, { ctrlKey, altKey }) {
	let seq = ch;
	if (ctrlKey && /^[a-z@[\\\]^_]$/i.test(ch)) seq = String.fromCharCode(ch.toUpperCase().charCodeAt(0) & 31);
	return altKey ? `\x1b${seq}` : seq;
}

/** An accessory key while the box has focus; false leaves it to the usual handling. */
function pressTermKey(def) {
	if (def.clipboard === 'paste') {
		navigator.clipboard
			.readText()
			.then((text) => {
				if (!text) return;
				const input = document.getElementById('hd-term-text');
				input.setRangeText(text, ...termSelection(), 'end');
				fitTermInput(input);
			})
			.catch(() => openInputSheet({ terminal: true }));
		return true;
	}
	if (!def.key || !TERM_KEYS[def.key]) return false;
	const { altKey } = consumeSticky();
	flushTermInput(altKey ? `\x1b${TERM_KEYS[def.key]}` : TERM_KEYS[def.key]);
	return true;
}

function termSelection() {
	const input = document.getElementById('hd-term-text');
	return [input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length];
}

function toggleTermInput() {
	state.termInput = !state.termInput;
	try {
		localStorage.setItem('handide.termInput', state.termInput ? '1' : '0');
	} catch {}
	render();
	if (state.termInput) document.getElementById('hd-term-text').focus();
	toast(state.termInput ? t('term.on') : t('term.off', t('key.input')));
}

// ---------------------------------------------------------------- input sheet

/** @param {{ terminal?: boolean }} [opts] terminal: send the text to the terminal's shell */
function openInputSheet(opts = {}) {
	const target = focusTarget();
	// A synthetic paste into the terminal goes missing on iOS; the shell gets it from VS Code instead.
	const toTerminal = state.bridge && (opts.terminal || target?.classList?.contains('xterm-helper-textarea'));
	const sheet = document.getElementById('hd-sheet');
	const area = sheet.querySelector('textarea');
	sheet.hidden = false;
	area.value = '';
	area.placeholder = t(opts.terminal ? 'sheet.terminal' : 'sheet.placeholder');
	area.focus();
	render();
	sheet.onsubmit = async (e) => {
		e.preventDefault();
		sheet.hidden = true;
		if (area.value && toTerminal) bridgeCall('workbench.action.terminal.sendSequence', { text: area.value });
		else if (area.value && (await pasteInto(target, area.value)) === false) {
			sheet.hidden = false;
			area.focus();
			toast(t('sheet.failed'));
		}
		render();
	};
}

function closeInputSheet() {
	document.getElementById('hd-sheet').hidden = true;
	render();
}

/**
 * Inserts text at the cursor.
 * - Editor using EditContext (current Chrome, desktop and Android): a `textupdate`,
 *   the same path the soft keyboard uses. A synthetic paste is *accepted* there but
 *   inserts nothing on Android Chrome, so it is not used for the editor.
 * - Editor without EditContext: the companion inserts literal text through VS Code.
 * - Anything else (terminal, VS Code inputs, no companion): a paste.
 */
function pasteInto(target, text) {
	target.focus?.();
	let how;
	const ec = target.editContext;
	if (ec && typeof TextUpdateEvent === 'function') {
		const start = ec.selectionStart;
		const caret = start + text.length;
		ec.dispatchEvent(new TextUpdateEvent('textupdate', { text, updateRangeStart: start, updateRangeEnd: ec.selectionEnd, selectionStart: caret, selectionEnd: caret }));
		how = 'textupdate';
	} else if (state.bridge && target.closest?.(`${state.selectors.parts.editor} .monaco-editor`)) {
		// WebKit can acknowledge a synthetic paste without changing the document.
		// appendText in the companion keeps $, braces and backslashes literal.
		document.documentElement.dataset.hdLastPaste = 'bridge insert requested';
		return bridgeCall('handide.insertText', { text, path: state.activePath }).then((r) => {
			document.documentElement.dataset.hdLastPaste = `bridge insert ${r?.ok ? 'ok' : 'failed'}`;
			return !!r?.ok;
		});
	} else {
		const data = new DataTransfer();
		data.setData('text/plain', text);
		const handled = !target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
		how = `paste handled=${handled}`;
	}
	// Breadcrumb for `npm run check` when an insert goes missing.
	document.documentElement.dataset.hdLastPaste = `${target.tagName}.${[...(target.classList || [])].join('.')} ${how}`;
	return true;
}

// ---------------------------------------------------------------- menu sheet

function openMenu() {
	closeDrawer();
	state.menuOpen = true;
	document.documentElement.classList.add('hd-menu-open');
	document.activeElement?.blur?.(); // no soft keyboard under the sheet
	renderMenuHead();
	loadScreenStatus(); // handremote may have started or stopped since
	render();
	loadDevices(); // their online state may have changed since
}

function closeMenu() {
	if (!state.menuOpen) return;
	state.menuOpen = false;
	document.getElementById('hd-settings')?.setAttribute('hidden', '');
	document.getElementById('hd-menu').dataset.panel = '';
	document.documentElement.classList.remove('hd-menu-open');
	render();
}


// Language (gear in the menu head) and the panel it opens.
function setLang(code) {
	if (!STRINGS[code] || code === lang) return;
	lang = code;
	try {
		localStorage.setItem('handide.lang', code);
	} catch {}
	document.documentElement.lang = code;
	applyI18n();
	for (const b of document.querySelectorAll('#hd-settings [data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
	state.viewbarFor = null; // the view bar would keep its previous strings
	render();
	renderDrawer();
	renderMenuHead();
	renderDevices();
	renderNotificationHistory();
	if (voice.rec) renderVoice();
}

function toggleSettings() {
	const panel = document.getElementById('hd-settings');
	if (!panel) return;
	const open = panel.hidden;
	panel.hidden = !open;
	document.getElementById('hd-menu').dataset.panel = open ? 'settings' : '';
	document.querySelector('#hd-menu [data-act="settings"]')?.setAttribute('aria-expanded', String(open));
	if (open) renderNotificationHistory();
	if (open) loadPushHistory();
	if (open) loadNotificationMailSettings();
}

function buildSettings() {
	const langs = Object.entries(LANGS).map(([code, name]) =>
		button({ class: 'hd-lang', 'data-lang': code, 'aria-pressed': String(code === lang) }, name, () => setLang(code)),
	);
	return el(
		'div',
		{ id: 'hd-settings', hidden: true },
		el('span', { class: 'hd-settings-label', 'data-i18n': 'settings.language' }, t('settings.language')),
		el('div', { class: 'hd-lang-list' }, langs),
		onOffRow('remote'),
		onOffRow('camera'),
		pushRow(),
		buildNotificationHistory(),
	);
}

// ---------------------------------------------------------------- notifications (web push)
//
// Notifications from this PC's handide (proxy/push.mjs), such as a finished download. On
// iPhone only handide added to the Home Screen may have them (Safari tabs have no push).
const b64uBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

async function pushSubscription() {
	try {
		const reg = await navigator.serviceWorker?.getRegistration('/');
		return (await reg?.pushManager?.getSubscription()) || null;
	} catch {
		return null;
	}
}

function pushRow() {
	const row = [
		el('span', { class: 'hd-settings-label hd-settings-next', 'data-i18n': 'settings.push' }, t('settings.push')),
		el(
			'div',
			{ class: 'hd-lang-list' },
			['on', 'off'].map((v) =>
				button({ class: 'hd-lang', 'data-push': v, 'aria-pressed': String(v === 'off') }, el('span', { 'data-i18n': `settings.${v}` }, t(`settings.${v}`)), () => setPush(v === 'on')),
			),
		),
	];
	pushSubscription().then(showPush);
	return row;
}

function showPush(sub) {
	for (const b of document.querySelectorAll('#hd-settings [data-push]')) b.setAttribute('aria-pressed', String((b.dataset.push === 'on') === !!sub));
}

async function setPush(on) {
	if (!on) {
		const sub = await pushSubscription();
		if (sub) {
			api(`${BASE}push/unsubscribe`, { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
			await sub.unsubscribe().catch(() => {});
		}
		showPush(null);
		return toast(t('push.off'));
	}
	// Safari tabs on iPhone have no PushManager: only the home-screen app does.
	if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
		const close = showNotice(el('strong', {}, t('push.homeTitle')), el('p', {}, t('push.home')), el('div', { class: 'hd-sheet-actions' }, el('button', { type: 'button', class: 'hd-notice-open', onclick: () => close() }, t('action.ok'))));
		return;
	}
	// Asked first, while the tap still counts (iPhone asks only from a tap).
	const permission = await Notification.requestPermission();
	if (permission !== 'granted') return toast(t('push.denied'));
	try {
		const reg = await navigator.serviceWorker.register(`${BASE}sw.js`, { scope: '/' });
		await navigator.serviceWorker.ready;
		const { key } = await api(`${BASE}push/key`);
		const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(key) }));
		await api(`${BASE}push/subscribe`, { method: 'POST', body: { subscription: sub.toJSON(), lang } });
		showPush(sub);
		toast(t('push.on'));
	} catch (err) {
		console.warn('[handide] push:', err);
		toast(t('push.failed'));
	}
}

// A tapped notification: handide opened (or was brought to the front) on what it is about.
function followNotification(href) {
	let u;
	try {
		u = new URL(href, location.href);
	} catch {
		return;
	}
	const download = u.searchParams.get('hd-download');
	if (!download) return;
	closeMenu();
	loadScreenStatus().then(() => showPreview(`${location.origin}${SCREEN_BASE}?download=${encodeURIComponent(download)}`));
}
navigator.serviceWorker?.addEventListener('message', (e) => e.data?.handide === 'notification' && followNotification(e.data.url));
navigator.serviceWorker?.addEventListener('message', (e) => e.data?.handide === 'notification-history' && loadPushHistory());
if (new URL(location.href).searchParams.has('hd-download')) {
	const href = location.href;
	const clean = new URL(location.href);
	clean.searchParams.delete('hd-download');
	history.replaceState(history.state, '', clean.pathname + clean.search + clean.hash);
	setTimeout(() => followNotification(href), 2500); // after the layer is up
}
// A web app tapped in handremote's own tab when this handide tab was gone: ?hd-preview=<port>.
{
	const u = new URL(location.href);
	const port = Number(u.searchParams.get('hd-preview'));
	if (u.searchParams.has('hd-preview')) {
		u.searchParams.delete('hd-preview');
		history.replaceState(history.state, '', u.pathname + u.search + u.hash);
		if (Number.isInteger(port) && port > 0 && port < 65536) setTimeout(() => showPreview(`${location.origin}${PORT_BASE}${port}/`), 2500);
	}
}

// Icons the phone can hide (Settings): the PC remote icon (handremote) on the current PC's
// chip, also turned off by "Don't use" in its guide, and the PC webcam in the menu head.
const ICON_PREFS = {
	remote: { key: 'handide.remoteIcon', label: 'settings.remote', apply: () => renderDevices() },
	camera: { key: 'handide.cameraIcon', label: 'settings.camera', apply: applyCameraIcon },
};

function iconOn(name) {
	try {
		return localStorage.getItem(ICON_PREFS[name].key) !== '0';
	} catch {
		return true;
	}
}

function setIcon(name, on) {
	try {
		localStorage.setItem(ICON_PREFS[name].key, on ? '1' : '0');
	} catch {}
	for (const b of document.querySelectorAll(`#hd-settings [data-pref="${name}"]`)) b.setAttribute('aria-pressed', String((b.dataset.value === 'on') === on));
	ICON_PREFS[name].apply();
}

function onOffRow(name) {
	const { label } = ICON_PREFS[name];
	return [
		el('span', { class: 'hd-settings-label hd-settings-next', 'data-i18n': label }, t(label)),
		el(
			'div',
			{ class: 'hd-lang-list' },
			['on', 'off'].map((v) =>
				button({ class: 'hd-lang', 'data-pref': name, 'data-value': v, 'aria-pressed': String(iconOn(name) === (v === 'on')) }, el('span', { 'data-i18n': `settings.${v}` }, t(`settings.${v}`)), () =>
					setIcon(name, v === 'on'),
				),
			),
		),
	];
}

const remoteIconOn = () => iconOn('remote');
const setRemoteIcon = (on) => setIcon('remote', on);

function applyCameraIcon() {
	const b = document.querySelector('#hd-menu [data-act="camera"]');
	if (b) b.hidden = !iconOn('camera');
}

function renderMenuHead() {
	const folder = document.getElementById('hd-menu-folder');
	const pc = currentDevice();
	if (folder) folder.textContent = [pc?.name, state.folder?.name].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- other PCs
//
// With other PCs set up ("handide devices add"), picking one here opens that PC's own
// address (its Tailscale link) when it has one, so it keeps working while the PC this link
// belongs to is off, and no editor traffic makes a second hop. A PC without one is relayed
// by this PC (proxy/devices.mjs). Switching is a plain navigation either way, so it reloads
// the editor of that PC with its own folder, terminals and extensions.

const currentDevice = () => (state.devices?.devices.length > 1 ? state.devices.devices.find((d) => d.id === state.devices.current) : null);

async function loadDevices() {
	const r = await api(`${BASE}devices`).catch(() => null);
	state.devices = r?.ok ? r : null;
	renderDevices();
	renderMenuHead();
	if (r?.ok) keepFallbackLinks(r.devices);
}

/**
 * When the PC this link belongs to is off, sw.js opens another one: it needs their links
 * kept here beforehand. It only opens a PC whose health check answers. Needs a trusted
 * certificate (the ts.net address), as service workers do; with the self-signed LAN one
 * the registration just fails.
 */
function keepFallbackLinks(list) {
	const own = list.find((d) => !d.id);
	const pcs = list.filter((d) => d.id && d.link).map(({ name, link }) => ({ name, link }));
	const self = own?.link ?? null;
	const selfName = own?.name ?? '';
	navigator.serviceWorker?.register(`${BASE}sw.js`, { scope: '/' }).catch(() => {});
	globalThis.caches
		?.open('handide-fallback')
		.then((c) => c.put(`${BASE}fallback.json`, new Response(JSON.stringify({ pcs, self, selfName }), { headers: { 'content-type': 'application/json' } })))
		.catch(() => {});
}

function renderDevices() {
	const box = document.getElementById('hd-devices');
	if (!box) return;
	const list = state.devices?.devices ?? [];
	// One PC alone is listed too while the remote icon is on: its chip carries the icon.
	box.hidden = list.length < 2 && !(list.length && remoteIconOn());
	box.replaceChildren(
		el(
			'div',
			{ class: 'hd-device-list' },
			list.map((d) =>
				button(
					{ class: 'hd-device', 'aria-pressed': String(d.id === state.devices.current), 'data-online': String(d.online) },
					[icon('vm'), el('span', {}, d.name), d.online ? null : el('small', {}, t('devices.offline')), d.id === state.devices.current ? remoteIcon() : null],
					() => useDevice(d),
				),
			),
		),
	);
}

// The PC's screen (handremote) from a small icon right of the current PC's name. Only a tap
// on the icon itself opens it; the rest of the chip still picks the PC.
function remoteIcon() {
	if (!remoteIconOn()) return null;
	const b = el('span', { class: 'hd-device-remote', role: 'button', 'data-ready': String(screenState.available), 'aria-label': t('pc.open'), 'data-i18n-aria': 'pc.open' }, icon('remote'));
	onTap(b, (e) => {
		e.stopPropagation(); // the chip's own tap (pick this PC) must not run too
		pressMenu('pc');
	});
	return b;
}

async function useDevice(d) {
	if (d.id === state.devices.current) return closeMenu();
	if (!d.online) return toast(t('devices.unreachable', d.name));
	toast(t('devices.switching', d.name));
	if (!d.link) return void (location.href = `${BASE}devices/use?id=${encodeURIComponent(d.id)}`);
	// Relaying another PC now: this PC is picked back first, or its own link would keep
	// opening that relay instead of this PC.
	if (state.devices.current) await fetch(`${BASE}devices/use?id=`, { redirect: 'manual', credentials: 'same-origin' }).catch(() => {});
	location.href = d.link;
}

// ---------------------------------------------------------------- drawer

function openDrawer() {
	closeMenu();
	state.drawerOpen = true;
	document.documentElement.classList.add('hd-drawer-open');
	document.activeElement?.blur?.(); // no soft keyboard over the tree
	refreshState();
	render();
}

function closeDrawer() {
	if (!state.drawerOpen) return;
	state.drawerOpen = false;
	state.picker = null;
	document.documentElement.classList.remove('hd-drawer-open');
	render();
}

const samePath = (a, b) => !!a && !!b && (APPLE || !/^[a-z]:/i.test(a) ? a === b : a.toLowerCase() === b.toLowerCase());

async function toggleDir(path) {
	const node = state.tree.get(path);
	if (node) node.open = !node.open;
	else await loadDir(path, true);
	// New files and folders go into the folder opened last.
	state.targetDir = state.tree.get(path)?.open ? path : parentOf(path);
	renderDrawer();
}

// ---- find: names under the drawer's folder (proxy/bridge.mjs: findFiles), nearest first.
// A file opens (long press: its actions); a folder opens in the tree.
const drawerFind = { q: '', results: null, more: false, timer: 0, seq: 0 };

function drawerFindBox(head, shown) {
	let box = document.getElementById('hd-drawer-find');
	if (!box) {
		const input = el('input', { type: 'search', placeholder: t('drawer.find'), 'aria-label': t('drawer.find'), enterkeyhint: 'search', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
		input.addEventListener('input', () => {
			drawerFind.q = input.value;
			clearTimeout(drawerFind.timer);
			// The old matches go at once: what shows always belongs to what is typed.
			drawerFind.results = null;
			drawerFind.seq++;
			renderDrawer();
			if (input.value.trim()) drawerFind.timer = setTimeout(runDrawerFind, 250);
		});
		box = el('div', { id: 'hd-drawer-find' }, icon('search'), input);
		head.after(box);
	}
	box.hidden = !shown;
}

async function runDrawerFind() {
	const folder = state.folder;
	const q = drawerFind.q.trim();
	if (!folder || !q) return;
	const seq = ++drawerFind.seq;
	const r = await api(`${BASE}fs/find?path=${encodeURIComponent(folder.path)}&q=${encodeURIComponent(q)}`).catch(() => null);
	if (seq !== drawerFind.seq) return; // typed on meanwhile
	drawerFind.results = r?.matches ?? [];
	drawerFind.more = r?.matches?.length >= 200 || r?.done === false;
	renderDrawer();
}

function renderFindResults(body, folder) {
	if (!drawerFind.results) return body.append(el('p', { class: 'hd-empty' }, '…'));
	if (!drawerFind.results.length) return body.append(el('p', { class: 'hd-empty' }, t('drawer.findNone')));
	for (const m of drawerFind.results) {
		const where = m.rel.includes('\\') || m.rel.includes('/') ? m.rel.slice(0, m.rel.length - m.name.length - 1) : folder.name;
		body.append(
			el(
				'button',
				{
					class: `hd-row hd-find-row${m.name.startsWith('.') ? ' dim' : ''}`,
					'data-find': m.rel,
					onclick: () => (m.dir ? revealDir(m.path) : openFile(m.path)),
					onlongpress: () => (m.dir ? showInfo(m.path) : showFileActions(m.path)),
				},
				icon(m.dir ? 'folder' : 'file'),
				el('span', { class: 'hd-row-label' }, m.name, el('small', {}, where)),
			),
		);
	}
	if (drawerFind.more) body.append(el('p', { class: 'hd-empty' }, t('drawer.findMore')));
}

/** A folder found: the search is cleared and the tree opens down to it. */
async function revealDir(path) {
	const root = state.folder?.path;
	if (!root) return;
	const input = document.querySelector('#hd-drawer-find input');
	if (input) input.value = '';
	drawerFind.q = '';
	drawerFind.results = null;
	const sep = root.includes('\\') ? '\\' : '/';
	// Read again from the top: the tree keeps what each folder held when first opened, and
	// what was found may have been made since.
	let dir = root;
	await loadDir(root, true);
	for (const part of path.slice(root.length).split(/[\\/]/).filter(Boolean)) {
		dir = dir.endsWith(sep) ? dir + part : dir + sep + part;
		await loadDir(dir, true);
	}
	state.targetDir = dir;
	renderDrawer();
	document.querySelector(`#hd-drawer-body .hd-row[data-path="${CSS.escape(dir)}"]`)?.scrollIntoView({ block: 'center' });
}

/** New file or folder in the folder opened last (or the root); the name may contain subfolders. */
async function createEntry(folder) {
	const root = state.folder?.path;
	if (!root) return;
	if (!state.bridge) return toast(t('need.create'));
	const dir = state.targetDir && state.targetDir.toLowerCase().startsWith(root.toLowerCase()) ? state.targetDir : root;
	const where = dir === root ? state.folder.name : `${state.folder.name}${dir.slice(root.length).replaceAll('\\', '/')}`;
	const name = window.prompt(t(folder ? 'prompt.newFolder' : 'prompt.newFile', where), '')?.trim();
	if (!name) return;
	const sep = dir.includes('\\') ? '\\' : '/';
	const target = `${dir.replace(/[\\/]$/, '')}${sep}${name.replace(/[\\/]+/g, sep)}`;
	const r = await bridgeCall('handide.create', { path: target, folder });
	if (!r) return toast(t('create.failed', name));
	await loadDir(dir, true);
	if (folder) {
		await loadDir(target, true);
		state.targetDir = target;
		renderDrawer();
		return;
	}
	state.activePath = target;
	closeDrawer();
	if (state.view !== 'editor' && state.view !== 'terminalDock') showView('editor');
}

async function openFile(path) {
	if (!state.bridge) return toast(t('need.open'));
	closeDrawer();
	closePreview(); // opening a file means the code
	await bridgeCall('vscode.open', { $file: path });
	state.activePath = path;
	if (state.view !== 'editor' && state.view !== 'terminalDock') showView('editor');
}

async function openPicker(path) {
	const r = await api(`${BASE}fs?path=${encodeURIComponent(path ?? '')}`).catch(() => null);
	if (!r?.ok) return toast(t('folder.unreadable'));
	state.picker = { path: r.path, parent: r.parent, entries: r.entries.filter((e) => e.dir) };
	renderDrawer();
}

async function openFolder(path) {
	if (!state.bridge) return toast(t('need.folder'));
	toast(t('folder.opening'));
	await bridgeCall('vscode.openFolder', { $file: path }, { forceReuseWindow: true });
}

/**
 * Activates on a real tap (pointer up close to where it went down), not on the
 * browser's synthesized click: VS Code's own touch gesture handler can end up
 * suppressing clicks page-wide, and a scroll in the drawer must not open a file.
 * Keyboard activation (click with detail 0) still works.
 */
function onTap(node, fn, long) {
	let down = null;
	let timer = 0;
	const cancel = () => ((down = null), clearTimeout(timer));
	node.addEventListener('pointerdown', (e) => {
		down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() };
		clearTimeout(timer);
		// Held still (a long press): `long` instead of the tap.
		if (long) timer = setTimeout(() => (cancel(), navigator.vibrate?.(10), long()), 500);
	});
	node.addEventListener('pointermove', (e) => {
		if (down?.id === e.pointerId && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) cancel();
	});
	node.addEventListener('pointerup', (e) => {
		const d = down;
		cancel();
		if (!d || d.id !== e.pointerId || Date.now() - d.t > 700) return;
		if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return;
		e.preventDefault();
		fn(e);
	});
	node.addEventListener('pointercancel', cancel);
	// The browser's own long-press menu (and a right click) would cover ours.
	if (long) node.addEventListener('contextmenu', (e) => e.preventDefault());
	node.addEventListener('click', (e) => {
		if (e.detail === 0) fn(e); // keyboard; pointer taps were handled on pointerup
		e.preventDefault();
	});
}

function el(tag, attrs = {}, ...children) {
	const e = document.createElement(tag);
	for (const [key, v] of Object.entries(attrs)) {
		if (key === 'class') e.className = v;
		else if (key === 'onclick') onTap(e, v, attrs.onlongpress);
		else if (key === 'onlongpress') continue;
		else if (key.startsWith('on')) e.addEventListener(key.slice(2), v);
		else if (v !== false && v != null) e.setAttribute(key, v === true ? '' : v);
	}
	for (const c of children.flat()) if (c != null) e.append(c);
	return e;
}
const icon = (name) => el('span', { class: `codicon codicon-${name}`, 'aria-hidden': 'true' });

function renderDrawer() {
	const body = document.getElementById('hd-drawer-body');
	const head = document.getElementById('hd-drawer-head');
	if (!body || !head) return;
	head.replaceChildren();
	body.replaceChildren();

	if (state.picker) {
		drawerFindBox(head, false);
		const { path, parent, entries } = state.picker;
		head.append(
			el('div', { class: 'hd-drawer-title' }, el('strong', {}, t('drawer.selectFolder')), el('small', {}, path || t('word.drives'))),
			el('button', { class: 'hd-icon-btn', 'aria-label': t('action.cancel'), onclick: () => ((state.picker = null), renderDrawer()) }, icon('close')),
		);
		if (parent !== null) body.append(row({ depth: 0, iconName: 'arrow-up', label: t('drawer.parent'), onclick: () => openPicker(parent) }));
		for (const e of entries) body.append(row({ depth: 0, iconName: 'folder', label: e.name, onclick: () => openPicker(e.path) }));
		if (!entries.length) body.append(el('p', { class: 'hd-empty' }, t('drawer.noSubfolders')));
		if (path) body.append(el('div', { class: 'hd-picker-actions' }, el('button', { class: 'hd-primary', onclick: () => openFolder(path) }, t('drawer.openHere'))));
		return;
	}

	const folder = state.folder;
	head.append(
		el(
			'div',
			{ class: 'hd-drawer-title', ...(folder && { onclick: () => {}, onlongpress: () => showInfo(folder.path) }) },
			el('strong', {}, folder?.name ?? t('drawer.noFolder')),
			el('small', {}, folder?.path ?? ''),
		),
		folder ? el('button', { class: 'hd-icon-btn', 'aria-label': t('aria.uploadImage'), title: t('aria.uploadImage'), onclick: chooseImage }, icon('file-media')) : null,
		folder ? el('button', { class: 'hd-icon-btn', 'aria-label': t('aria.newFile'), 'data-act': 'newFile', onclick: () => createEntry(false) }, icon('new-file')) : null,
		folder ? el('button', { class: 'hd-icon-btn', 'aria-label': t('aria.newFolder'), 'data-act': 'newFolder', onclick: () => createEntry(true) }, icon('new-folder')) : null,
		el('button', { class: 'hd-icon-btn', 'aria-label': t('aria.changeFolder'), 'data-act': 'changeFolder', title: t('aria.changeFolder'), onclick: () => openPicker(folder ? parentOf(folder.path) : '') }, icon('folder-opened')),
		el('button', { class: 'hd-icon-btn', 'aria-label': t('aria.refresh'), onclick: async () => { state.tree.clear(); if (folder) await loadDir(folder.path, true); renderDrawer(); } }, icon('refresh')),
		el('button', { class: 'hd-icon-btn', 'aria-label': t('aria.close'), onclick: closeDrawer }, icon('close')),
	);
	drawerFindBox(head, !!folder);
	if (folder && drawerFind.q.trim()) return renderFindResults(body, folder);
	if (!folder) {
		body.append(
			el('p', { class: 'hd-empty' }, state.bridge ? t('drawer.empty') : t('drawer.waiting')),
			el('div', { class: 'hd-picker-actions' }, el('button', { class: 'hd-primary', onclick: () => openPicker('') }, t('drawer.openFolder'))),
		);
		return;
	}
	if (samePath(state.info?.path, folder.path)) body.append(infoBox(state.info));
	const walk = (dir, depth) => {
		const node = state.tree.get(dir);
		if (!node?.open) return;
		for (const e of node.entries.slice(0, 500)) {
			const open = e.dir && state.tree.get(e.path)?.open;
			body.append(
				row({
					depth,
					iconName: e.dir ? (open ? 'chevron-down' : 'chevron-right') : 'file',
					label: e.name,
					dim: e.name.startsWith('.'),
					active: !e.dir && samePath(e.path, state.activePath),
					path: e.path,
					onclick: () => (e.dir ? toggleDir(e.path) : openFile(e.path)),
					onlongpress: e.dir ? () => showInfo(e.path) : () => showFileActions(e.path),
				}),
			);
			if (e.dir && samePath(state.info?.path, e.path)) body.append(infoBox(state.info, depth));
			if (open) walk(e.path, depth + 1);
		}
		if (node.entries.length > 500) body.append(el('p', { class: 'hd-empty' }, t('drawer.more', node.entries.length - 500)));
	};
	walk(folder.path, 0);
}

// A long-pressed file in the drawer: the file to the phone (an .apk then installs), to the
// share sheet (AirDrop, Bluetooth, messengers, mail…), a link with its QR code, and for an
// .ipa an iOS install link. The share sheet gets the file read first; iOS allows it only
// right in a tap, so when the file was not ready yet the second tap shares it.
function showFileActions(path) {
	const name = path.split(/[\\/]/).pop();
	const url = `${BASE}download?path=${encodeURIComponent(path)}`;
	let file = null;
	let reading = null;
	const read = () =>
		(reading ??= fetch(url, { credentials: 'same-origin' })
			.then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
			.then((b) => (file = new File([b], name, { type: b.type || 'application/octet-stream' }))));
	let close = () => {};
	const act = (key, a, onclick) => el('button', { type: 'button', 'data-file-act': a, onclick }, t(key));
	close = showNotice(
		el('strong', {}, name),
		el('small', { class: 'hd-file-path' }, path),
		el(
			'div',
			{ class: 'hd-sheet-actions hd-file-actions' },
			act('file.download', 'download', () => {
				const a = el('a', { href: url, download: name });
				document.body.append(a);
				a.click();
				a.remove();
				close();
			}),
			act('gallery.share', 'share', async () => {
				const ready = !!file;
				try {
					const f = file || (await read());
					if (!navigator.canShare?.({ files: [f] })) return close(), linkPaths([path]);
					await navigator.share({ files: [f] });
					close();
				} catch (err) {
					if (err?.name === 'NotAllowedError' && !ready) toast(t('share.again'));
					else if (err?.name !== 'AbortError') toast(err?.message || String(err));
				}
			}),
			act('gallery.link', 'link', () => (close(), linkPaths([path]))),
			/\.ipa$/i.test(name) ? act('file.iosInstall', 'ios', () => (close(), linkPaths([path], true))) : null,
		),
	);
	document.getElementById('hd-notice')?.setAttribute('data-file', '');
}

/**
 * A long-pressed folder: where its project is besides this PC (the git remotes, e.g. its
 * GitHub page), to open or share when talking about it from another device. Long-press
 * again, or the ×, to close.
 */
async function showInfo(path) {
	if (samePath(state.info?.path, path)) return closeInfo();
	state.info = { path, data: null };
	renderDrawer();
	const data = await api(`${BASE}git?path=${encodeURIComponent(path)}`).catch(() => null);
	if (state.info?.path !== path) return;
	state.info.data = data?.ok ? data : { failed: true };
	renderDrawer();
}

function closeInfo() {
	state.info = null;
	renderDrawer();
}

function infoBox({ path, data }, depth = -1) {
	const box = el('div', { class: 'hd-info', style: `margin-left:${16 + (depth + 1) * 14}px` });
	box.append(el('button', { class: 'hd-icon-btn hd-info-close', 'aria-label': t('aria.close'), onclick: closeInfo }, icon('close')));
	if (!data) return box.append(el('p', { class: 'hd-info-note' }, '…')), box;
	if (data.failed) return box.append(el('p', { class: 'hd-info-note' }, t('info.failed'))), box;
	if (!data.root) box.append(el('p', { class: 'hd-info-note' }, t('info.noRepo')));
	else if (!data.remotes.length) box.append(el('p', { class: 'hd-info-note' }, t('info.noRemote')));
	for (const r of data.remotes) {
		const link = r.web ?? r.url;
		box.append(
			data.remotes.length > 1 || r.name !== 'origin' ? el('small', {}, r.name) : null,
			el('div', { class: 'hd-info-url' }, link),
			el(
				'div',
				{ class: 'hd-info-actions' },
				el('button', { onclick: () => copyText(link, t('info.copied')) }, icon('copy'), t('info.copyLink')),
				r.web ? el('button', { onclick: () => window.open(r.web, '_blank', 'noopener') }, icon('link-external'), t('info.open')) : null,
			),
		);
	}
	if (data.branch) box.append(el('small', {}, t('info.branch', data.branch)));
	box.append(
		el('div', { class: 'hd-info-url hd-info-path' }, path),
		el('div', { class: 'hd-info-actions' }, el('button', { onclick: () => copyText(path, t('info.copied')) }, icon('copy'), t('info.copyPath'))),
	);
	return box;
}

function parentOf(path) {
	const i = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
	if (i <= 0) return '';
	const p = path.slice(0, i);
	return /^[a-z]:$/i.test(p) ? `${p}\\` : p;
}

function row({ depth, iconName, label, onclick, onlongpress, dim, active, path }) {
	return el(
		'button',
		{ class: `hd-row${dim ? ' dim' : ''}${active ? ' active' : ''}`, style: `padding-left:${16 + depth * 14}px`, 'data-path': path, onclick, onlongpress },
		icon(iconName),
		el('span', { class: 'hd-row-label' }, label),
	);
}

// ---------------------------------------------------------------- gestures

// Left edge swipe opens the file drawer, right edge swipe the AI drawer; each closes by
// swiping back the way it came (the AI drawer on its bar or from the left edge), and
// the menu sheet and the terminal's grab bar close when swiped down. Touches that
// belong to the layer are kept from VS Code's own gesture handler: a swipe that starts
// on the editor and ends over a layer element would otherwise leave it thinking a
// finger is still down, and it then swallows every following tap.
function installGestures() {
	let start = null;
	const ours = (e) => !!e.target.closest?.('#hd-drawer, #hd-scrim, #hd-menu, #hd-menu-scrim, #hd-fab, #hd-viewbar, #hd-gallery, #hd-notification-history, #hd-agents');
	const edge = (z) => z === 'leftEdge' || z === 'rightEdge';
	const zoneOf = (e, t) => {
		if (e.touches.length !== 1) return null;
		if (e.target.closest('#hd-notification-history, #hd-agents')) return null;
		const free = !state.drawerOpen && !state.menuOpen;
		if (free && t.clientX < 18) return 'leftEdge';
		if (free && t.clientX > document.documentElement.clientWidth - 18 && state.view !== 'ai') return 'rightEdge';
		if (state.drawerOpen && e.target.closest('#hd-drawer, #hd-scrim')) return 'drawer';
		// Settings and its history list scroll normally; only the sheet's head/tiles
		// use the swipe-down-to-close gesture.
		if (state.menuOpen && e.target.closest('#hd-settings')) return null;
		if (state.menuOpen && e.target.closest('#hd-menu')) return 'menu';
		if (e.target.closest('#hd-viewbar')) return VIEW_BARS[state.view]?.side ?? null;
		return null;
	};
	document.addEventListener(
		'touchstart',
		(e) => {
			const t = e.touches[0];
			const zone = zoneOf(e, t);
			start = zone ? { x: t.clientX, y: t.clientY, zone } : null;
			if (edge(start?.zone) || ours(e)) e.stopPropagation();
		},
		{ passive: true, capture: true },
	);
	document.addEventListener(
		'touchmove',
		(e) => {
			if (edge(start?.zone) || ours(e)) e.stopPropagation();
		},
		{ passive: true, capture: true },
	);
	document.addEventListener(
		'touchend',
		(e) => {
			const s0 = start;
			start = null;
			if (edge(s0?.zone) || ours(e)) e.stopPropagation();
			if (!s0) return;
			const t = e.changedTouches[0];
			const dx = t.clientX - s0.x;
			const dy = t.clientY - s0.y;
			const sideways = Math.abs(dy) < 60;
			const downward = Math.abs(dx) < 80;
			if (s0.zone === 'leftEdge' && dx > 50 && sideways) state.view === 'ai' ? showView('editor') : openDrawer();
			else if (s0.zone === 'rightEdge' && dx < -50 && sideways) showView('ai');
			else if (s0.zone === 'drawer' && dx < -60 && sideways) closeDrawer();
			else if (s0.zone === 'menu' && dy > 60 && downward) closeMenu();
			else if (s0.zone === 'bottom' && dy > 40 && downward) showView('editor');
			else if (s0.zone === 'right' && dx > 50 && sideways) showView('editor');
		},
		{ passive: true, capture: true },
	);
}

// ---------------------------------------------------------------- floating button

const FAB_SIZE = 52;
const FAB_MARGIN = 12;

function loadFab() {
	try {
		const f = JSON.parse(localStorage.getItem('handide.fab'));
		if ((f?.side === 'left' || f?.side === 'right') && f.y >= 0 && f.y <= 1) return f;
	} catch {
		// unreadable: default position
	}
	return { side: 'right', y: 0.72 };
}

/** The band the button may sit in: between the top inset and our bottom bars. */
// Pages in the preview keep their own bar at the top (handremote's back to the list): the
// button stays below it while the preview is open.
const PAGE_BAR = 56;

function fabBand() {
	let top = (vv?.offsetTop || 0) + reservedTop + FAB_MARGIN;
	const frame = state.previewOpen && document.querySelector('#hd-preview iframe');
	if (frame) top = Math.max(top, frame.getBoundingClientRect().top + PAGE_BAR + FAB_MARGIN);
	let bottom = (vv?.offsetTop || 0) + realViewportHeight() - reservedBottom - FAB_SIZE - FAB_MARGIN;
	// Above the terminal drawer, off its grab bar.
	const bar = document.getElementById('hd-viewbar');
	if (VIEW_BARS[state.view]?.side === 'bottom' && bar && !bar.hidden) bottom = Math.min(bottom, bar.getBoundingClientRect().top - FAB_SIZE - FAB_MARGIN);
	return { top, bottom: Math.max(top, bottom), width: document.documentElement.clientWidth };
}

function placeFab() {
	const fab = document.getElementById('hd-fab');
	if (!fab || fab.dataset.dragging) return;
	const band = fabBand();
	fab.style.left = `${state.fab.side === 'left' ? FAB_MARGIN : band.width - FAB_SIZE - FAB_MARGIN}px`;
	fab.style.top = `${Math.round(band.top + state.fab.y * (band.bottom - band.top))}px`;
}

// Tap opens the menu; dragging moves the button, which then snaps to the nearest side.
function installFab(fab) {
	let down = null;
	fab.addEventListener('pointerdown', (e) => {
		e.preventDefault();
		const r = fab.getBoundingClientRect();
		down = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, t: Date.now(), moved: false };
		fab.setPointerCapture?.(e.pointerId);
	});
	fab.addEventListener('pointermove', (e) => {
		if (!down || down.id !== e.pointerId) return;
		if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) return;
		down.moved = true;
		fab.dataset.dragging = '1';
		const band = fabBand();
		fab.style.left = `${Math.min(band.width - FAB_SIZE, Math.max(0, e.clientX - down.dx))}px`;
		fab.style.top = `${Math.min(band.bottom, Math.max(band.top, e.clientY - down.dy))}px`;
	});
	const end = (e) => {
		const d = down;
		down = null;
		if (!d || d.id !== e.pointerId) return;
		delete fab.dataset.dragging;
		if (!d.moved) {
			if (e.type === 'pointerup' && Date.now() - d.t < 700) openMenu();
			return;
		}
		const r = fab.getBoundingClientRect();
		const band = fabBand();
		state.fab = {
			side: r.left + r.width / 2 < band.width / 2 ? 'left' : 'right',
			y: band.bottom > band.top ? Math.min(1, Math.max(0, (r.top - band.top) / (band.bottom - band.top))) : 0,
		};
		localStorage.setItem('handide.fab', JSON.stringify(state.fab));
		placeFab();
	};
	fab.addEventListener('pointerup', end);
	fab.addEventListener('pointercancel', end);
	fab.addEventListener('click', (e) => {
		if (e.detail === 0) openMenu(); // keyboard
		e.preventDefault();
	});
}

// ---------------------------------------------------------------- view bar

// Laid exactly over the title strip of the part the view shows, so VS Code's desktop
// tabs and buttons there are covered by a phone header. Sized from the DOM only.
function renderViewbar() {
	const bar = document.getElementById('hd-viewbar');
	const key = `${state.view}:${state.bridge}`;
	if (!bar || state.viewbarFor === key) return;
	state.viewbarFor = key;
	const def = VIEW_BARS[state.view];
	bar.replaceChildren();
	bar.classList.toggle('hd-grab', def?.side === 'bottom');
	if (!def) return;
	if (def.side === 'bottom') bar.append(el('span', { class: 'hd-grip', 'aria-hidden': 'true' }));
	bar.append(
		button({ class: 'hd-icon-btn', 'aria-label': t('aria.close'), 'data-act': 'back' }, icon(def.side === 'bottom' ? 'chevron-down' : 'chevron-right'), () => showView('editor')),
		def.agents && state.bridge
			? button({ class: 'hd-viewbar-title hd-agent-btn', 'aria-label': t('aria.pickAgent'), 'data-act': 'agents' }, [el('span', { class: 'hd-agent-name' }, partLabel(def) || t(def.title)), icon('chevron-down')], toggleAgents)
			: el('span', { class: 'hd-viewbar-title' }, t(def.title)),
		...(def.agents && state.bridge ? [button({ class: 'hd-icon-btn hd-agent-reload', 'aria-label': t('ext.reloadAll'), 'data-act': 'reloadAll' }, icon('refresh'), reloadAllExtensions)] : []),		...def.actions.map(([iconName, label, action]) =>
			button({ class: 'hd-icon-btn', 'aria-label': t(label), 'data-act': action }, icon(iconName), () => (LAYER_ACTIONS[action] ? LAYER_ACTIONS[action]() : runAction(action))),
		),
	);
	renderVoice();
	if (def.agents && state.bridge) {
		// How many there are to switch between, so the pill does not read as a lone title.
		loadAgents().then((items) => {
			const btn = bar.querySelector('[data-act="agents"]');
			if (btn && items?.length > 1) btn.dataset.count = t('count.views', items.length);
		});
	}
}

function loadAgents() {
	if (state.agents) return Promise.resolve(state.agents);
	if (!state.agentsLoading) {
		state.agentsLoading = bridgeCall('handide.extensionViews')
			.then((items) => (state.agents = (items || []).map((item) => ({ ...item, ...(item.extensionId ? { extensionId: item.extensionId.toLowerCase() } : {}) }))))
			.finally(() => (state.agentsLoading = null));
	}
	return state.agentsLoading;
}

// Phones offer no paste inside the terminal (xterm draws it; iOS shows no paste menu).
// The clipboard goes to the shell with VS Code's own "send sequence"; where the browser
// will not hand the clipboard over, the text box opens to paste into by hand.
async function pasteToTerminal() {
	let text = null;
	try {
		text = await navigator.clipboard.readText();
	} catch {}
	if (text == null) return openInputSheet({ terminal: true });
	if (!text) return toast(t('clip.empty'));
	await bridgeCall('workbench.action.terminal.sendSequence', { text });
}

function partLabel(def) {
	const sel = state.selectors.partTitleLabels?.[def.part];
	return (sel && document.querySelector(sel)?.textContent.trim()) || '';
}

// ---------------------------------------------------------------- agent picker (AI view)

const AGENT_ORDER_KEY = 'handide.agentOrder';
const orderIds = (ids) => Array.isArray(ids) ? [...new Set(ids.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 512))].slice(0, 1000) : [];
function cachedAgentOrder() {
	try { const saved = JSON.parse(localStorage.getItem(AGENT_ORDER_KEY) || '{}'); return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}; } catch { return {}; }
}
const cachedOrder = cachedAgentOrder();
const agentOrder = { ids: orderIds(cachedOrder.ids), dirty: !!cachedOrder.dirty, revision: 0, saving: null };
let agentPickerGeneration = 0;
function cacheAgentOrder() {
	try { localStorage.setItem(AGENT_ORDER_KEY, JSON.stringify({ ids: agentOrder.ids, dirty: agentOrder.dirty })); } catch {}
}
async function agentOrderRequest(method = 'GET', body) {
	const json = body ? JSON.stringify(body) : undefined;
	const response = await fetch(`${BASE}agent-order`, { method, headers: { 'x-handide': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: json, keepalive: !!json && new TextEncoder().encode(json).length < 60_000, signal: AbortSignal.timeout(8000) });
	if (!response.ok) throw new Error('order unavailable');
	const result = await response.json();
	if (!result?.ok) throw new Error('order unavailable');
	return result;
}
function syncAgentOrder() {
	if (agentOrder.saving) return agentOrder.saving;
	agentOrder.saving = (async () => {
		while (agentOrder.dirty) {
			const revision = agentOrder.revision;
			await agentOrderRequest('POST', { ids: agentOrder.ids });
			if (revision === agentOrder.revision) { agentOrder.dirty = false; cacheAgentOrder(); }
		}
	})().finally(() => { agentOrder.saving = null; });
	return agentOrder.saving;
}
async function loadAgentOrder() {
	try {
		if (agentOrder.dirty) return await syncAgentOrder();
		const revision = agentOrder.revision;
		const saved = await agentOrderRequest();
		if (revision !== agentOrder.revision) return;
		if (saved.saved) { agentOrder.ids = orderIds(saved.ids); cacheAgentOrder(); }
		else if (agentOrder.ids.length) { agentOrder.dirty = true; cacheAgentOrder(); await syncAgentOrder(); }
	} catch {} // a pending local save wins over an old server value on the next open
}
function orderedAgents(items) {
	const rank = new Map(agentOrder.ids.map((id, index) => [id, index]));
	return [...items].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
}
function saveVisibleAgentOrder(list) {
	const visible = [...list.querySelectorAll(':scope > [data-order-id]')].map((row) => row.dataset.orderId);
	const shown = new Set(visible);
	const known = orderIds([...agentOrder.ids, ...(state.agents || []).map((a) => a.id)]);
	let next = 0;
	// Keep hidden and temporarily uninstalled views in their saved slots.
	agentOrder.ids = known.map((id) => shown.has(id) ? visible[next++] : id);
	agentOrder.revision++;
	agentOrder.dirty = true;
	cacheAgentOrder();
	void syncAgentOrder().then(() => toast(t('ext.orderSaved')), () => toast(t('ext.orderFailed')));
}

let agentDrag = null;
function cancelAgentDrag() {
	if (!agentDrag) return;
	const drag = agentDrag;
	agentDrag = null;
	cancelAnimationFrame(drag.frame);
	for (const row of drag.original) drag.list.insertBefore(row, drag.footer);
	drag.row.classList.remove('hd-agent-dragging');
	drag.list.classList.remove('hd-agent-reordering');
	if (drag.list.hasPointerCapture?.(drag.id)) drag.list.releasePointerCapture(drag.id);
}
function installAgentReorder(list) {
	if (list.dataset.reorderInstalled) return;
	list.dataset.reorderInstalled = 'true';
	const place = (y) => {
		const drag = agentDrag;
		if (!drag) return;
		const next = [...list.querySelectorAll(':scope > [data-order-id]')].find((row) => row !== drag.row && y < row.getBoundingClientRect().top + row.offsetHeight / 2);
		const before = next || drag.footer;
		if (drag.row.nextElementSibling !== before) list.insertBefore(drag.row, before);
	};
	const scroll = () => {
		const drag = agentDrag;
		if (!drag?.moved) return;
		const box = list.getBoundingClientRect();
		const amount = drag.y < box.top + 30 ? -8 : drag.y > box.bottom - 30 ? 8 : 0;
		if (amount) { list.scrollTop += amount; place(drag.y); }
		drag.frame = requestAnimationFrame(scroll);
	};
	list.addEventListener('pointerdown', (event) => {
		const handle = event.target.closest('[data-agent-drag]');
		if (!handle || event.button !== 0 || agentDrag) return;
		event.preventDefault();
		event.stopPropagation();
		agentDrag = { list, row: handle.closest('[data-order-id]'), id: event.pointerId, x: event.clientX, y: event.clientY, startY: event.clientY, moved: false, original: [...list.querySelectorAll(':scope > [data-order-id]')], footer: list.querySelector(':scope > [data-agent="manage"]'), frame: 0 };
		list.setPointerCapture(event.pointerId);
	}, true);
	list.addEventListener('pointermove', (event) => {
		const drag = agentDrag;
		if (!drag || drag.id !== event.pointerId) return;
		event.preventDefault();
		drag.y = event.clientY;
		if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.startY) < 6) return;
		if (!drag.moved) {
			drag.moved = true;
			drag.row.classList.add('hd-agent-dragging');
			list.classList.add('hd-agent-reordering');
			drag.frame = requestAnimationFrame(scroll);
		}
		place(event.clientY);
	});
	list.addEventListener('pointerup', (event) => {
		const drag = agentDrag;
		if (!drag || drag.id !== event.pointerId) return;
		event.preventDefault();
		agentDrag = null;
		cancelAnimationFrame(drag.frame);
		drag.row.classList.remove('hd-agent-dragging');
		list.classList.remove('hd-agent-reordering');
		if (list.hasPointerCapture(event.pointerId)) list.releasePointerCapture(event.pointerId);
		if (drag.moved && drag.original.some((row, i) => row !== list.querySelectorAll(':scope > [data-order-id]')[i])) saveVisibleAgentOrder(list);
	});
	list.addEventListener('pointercancel', cancelAgentDrag);
	list.addEventListener('lostpointercapture', () => agentDrag && cancelAgentDrag());
	list.addEventListener('click', (event) => { if (event.target.closest('[data-agent-drag]')) { event.preventDefault(); event.stopPropagation(); } }, true);
	list.addEventListener('keydown', (event) => {
		if (!event.target.closest('[data-agent-drag]') || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
		event.preventDefault(); event.stopPropagation();
		const row = event.target.closest('[data-order-id]');
		const neighbor = event.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
		if (!neighbor?.dataset.orderId) return;
		list.insertBefore(row, event.key === 'ArrowUp' ? neighbor : neighbor.nextElementSibling);
		event.target.focus(); row.scrollIntoView({ block: 'nearest' });
		saveVisibleAgentOrder(list);
	});
}

// Extensions whose views this phone leaves out of the agent list (Go's outline, C#'s project
// details…): picked with the eye in "Manage extensions". VS Code's own views have no
// extension id and always stay.
const HIDDEN_AGENTS_KEY = 'handide.hiddenAgents';
function hiddenAgents() {
	try {
		const ids = JSON.parse(localStorage.getItem(HIDDEN_AGENTS_KEY) || '[]');
		return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string').map((id) => id.toLowerCase()) : []);
	} catch {
		return new Set();
	}
}
function setAgentHidden(id, hide) {
	id = id.toLowerCase();
	const set = hiddenAgents();
	if (hide) set.add(id);
	else set.delete(id);
	try {
		localStorage.setItem(HIDDEN_AGENTS_KEY, JSON.stringify([...set]));
	} catch {}
}

// VS Code's activity bar and side bar tabs are hidden on the phone; this list of every
// extension's views (Claude Code, Codex, Chat, and primary side bar / panel ones) replaces them.
async function toggleAgents() {
	const list = document.getElementById('hd-agents');
	if (!list.hidden) return closeAgents();
	const generation = ++agentPickerGeneration;
	state.managerStandalone = false;
	const all = await loadAgents();
	if (generation !== agentPickerGeneration) return;
	if (!all.length) return toast(t('ext.listFailed'));
	// Open from the local cache immediately; a slow PC must not block the picker.
	agentOrder.loading = loadAgentOrder().then(() => {
		if (generation !== agentPickerGeneration || list.hidden || agentDrag) return;
		const rows = new Map([...list.querySelectorAll(':scope > [data-order-id]')].map((row) => [row.dataset.orderId, row]));
		const footer = list.querySelector(':scope > [data-agent="manage"]');
		let before = footer;
		for (const item of orderedAgents(all).reverse()) {
			const row = rows.get(item.id);
			if (!row) continue;
			if (row.nextElementSibling !== before) list.insertBefore(row, before);
			before = row;
		}
		fitAgentsList(list);
	}).finally(() => { if (generation === agentPickerGeneration) agentOrder.loading = null; });
	const hidden = hiddenAgents();
	const items = orderedAgents(all).filter((a) => !a.extensionId || !hidden.has(a.extensionId));
	const current = partLabel(VIEW_BARS.ai).toLowerCase();
	list.replaceChildren(
		...items.map((a) => {
			// A small settings icon right after the name, for the extension the view belongs to
			// (VS Code's own Chat has none). Only a tap on the icon itself counts: it does not
			// reach the row, which picks the view.
			const settings = a.extensionId
				? button({ class: 'hd-agent-icon', 'data-settings': a.extensionId, 'aria-label': t('ext.settings') }, icon('gear'), async () => {
						closeAgents();
						state.view = 'editor';
						render();
						const result = await bridgeCall('handide.manageExtension', { id: a.extensionId, action: 'settings' });
						if (!result?.ok) toast(t('ext.openSettingsFailed'));
					})
				: null;
			for (const type of ['pointerdown', 'pointerup', 'click']) settings?.addEventListener(type, (e) => e.stopPropagation());
			const row = el(
				'div',
				{
					class: `hd-agent hd-extension-main${current.includes(a.title.toLowerCase()) ? ' active' : ''}`,
					role: 'button',
					'data-agent': a.id,
					'data-moved': a.views ? '' : null,
					onclick: () => {
						closeAgents();
						bridgeCall('handide.view', { view: 'ai', agent: a.id });
					},
				},
				el('div', { class: 'hd-agent-line' }, el('span', {}, a.title), settings),
				a.extension && a.extension !== a.title ? el('small', {}, a.extension) : null,
			);
			row.addEventListener('pointerdown', (e) => e.preventDefault()); // as button(): keep the editor's focus
			return el(
				'div',
				{ class: 'hd-extension hd-agent-order-row', 'data-order-id': a.id },
				el('button', { type: 'button', class: 'hd-agent-drag', 'data-agent-drag': a.id, 'aria-label': t('ext.reorder', a.title), title: t('ext.reorder', a.title) }, icon('gripper')),
				row,
				// Reloads the extension this view belongs to.
				a.extensionId
					? button({ class: 'hd-extension-action', 'data-reload': a.extensionId, 'aria-label': t('ext.reload') }, icon('refresh'), () => reloadExtension({ id: a.extensionId, title: a.extension, agent: a.id }))
					: null,
			);
		}),
		button({ class: 'hd-agent hd-agent-manage', 'data-agent': 'manage' }, [el('span', {}, t('ext.manageList')), el('small', {}, t('ext.manageHint'))], showInstalled),
	);
	installAgentReorder(list);
	const bar = document.getElementById('hd-viewbar').getBoundingClientRect();
	list.style.top = `${bar.bottom}px`;
	list.style.left = `${bar.left}px`;
	list.style.width = ''; // full width only for the manager and the marketplace
	list.hidden = false;
	state.agentsWidth = list.getBoundingClientRect().width; // the manager opened from here keeps it
	fitAgentsList(list);
	setTimeout(() => document.addEventListener('pointerdown', closeAgentsOutside, true));
}

// VS Code's Extensions view cannot leave the primary side bar, so the installed extensions
// are listed here; each opens its details page (enable/disable, uninstall, settings) as an editor.
async function showInstalled() {
	agentPickerGeneration++;
	cancelAgentDrag();
	const list = document.getElementById('hd-agents');
	const items = (await bridgeCall('handide.installedExtensions')) || [];
	const hidden = hiddenAgents();
	// Opened from the agent list: as wide as that list was (long text wraps).
	if (!state.managerStandalone && state.agentsWidth) list.style.width = `${state.agentsWidth}px`;
	const manage = async (id, action) => {
		closeAgents();
		state.view = 'editor';
		render();
		const result = await bridgeCall('handide.manageExtension', { id, action });
		if (!result?.ok) toast(t(action === 'settings' ? 'ext.openSettingsFailed' : 'ext.openManageFailed'));
	};
	list.replaceChildren(
		// Back, with reload all at the right end of the same row.
		el(
			'div',
			{ class: 'hd-extension' },
			button({ class: 'hd-agent hd-agent-manage hd-extension-main', 'data-agent': 'back' }, el('span', {}, t('action.back')), () => {
				closeAgents();
				if (!state.managerStandalone) toggleAgents();
			}),
			button({ class: 'hd-extension-action', 'data-agent': 'reload-all', 'aria-label': t('ext.reloadAll'), title: t('ext.reloadAllHint') }, icon('refresh'), reloadAllExtensions),
		),
		...items.map((x) => {
			// The eye: whether this extension's views are in the agent list on this phone.
			const row = el(
				'div',
				{ class: `hd-extension${hidden.has(x.id) ? ' hd-extension-hidden' : ''}` },
				button({ class: 'hd-agent hd-extension-main', 'data-extension': x.id }, [el('span', {}, x.title), el('small', {}, x.enabled ? x.id : t('ext.disabled', x.id))], () =>
					manage(x.id, 'details'),
				),
			);
			const eye = button({ class: 'hd-extension-action', 'data-visible': x.id }, null, () => {
				setAgentHidden(x.id, !hiddenAgents().has(x.id));
				paint();
			});
			const paint = () => {
				const off = hiddenAgents().has(x.id);
				eye.replaceChildren(icon(off ? 'eye-closed' : 'eye'));
				eye.setAttribute('aria-pressed', String(!off));
				eye.setAttribute('aria-label', t(off ? 'ext.show' : 'ext.hide', x.title));
				row.classList.toggle('hd-extension-hidden', off);
			};
			paint();
			row.append(eye);
			return row;
		}),
		...(items.length ? [] : [el('p', { class: 'hd-empty' }, t('ext.none'))]),
		// Pinned to the bottom like the agent list's "Manage extensions", while the list scrolls.
		button({ class: 'hd-agent hd-agent-manage hd-agent-footer', 'data-agent': 'install' }, [el('span', {}, t('ext.install')), el('small', {}, t('ext.installHint'))], showMarketplace),
	);
	fitAgentsList(list);
}

// The list ends on a row's bottom edge, not partway through one: its height is cut down to
// the rows that fit in 60% of the screen (above a pinned footer, if any), and scrolling
// stops with a row's bottom edge there (mobile.css).
function fitAgentsList(list) {
	list.style.maxHeight = '';
	list.style.scrollPaddingBottom = '';
	if (list.scrollHeight <= list.clientHeight) return;
	// A pinned footer keeps its room at the bottom; the rows above it end on an edge.
	const footer = list.querySelector(':scope > .hd-agent-footer');
	const below = footer?.offsetHeight ?? 0;
	const limit = list.clientHeight - below;
	let fit = 0;
	for (const row of list.children) {
		if (row === footer) continue;
		const bottom = row.offsetTop + row.offsetHeight;
		if (bottom > limit) break;
		fit = bottom;
	}
	fit += below;
	list.style.scrollPaddingBottom = `${below}px`; // scrolled rows stop with an edge on the footer
	// The workbench sizes border boxes: the visible area is then exactly down to that row's
	// bottom edge (its bottom padding would otherwise show a sliver of the next row).
	const edges = list.offsetHeight - list.clientHeight; // borders
	if (fit) list.style.maxHeight = `${fit + edges}px`;
}

// Extensions that failed to load. All of them: VS Code's "Restart Extension Host" (the
// companion restarts too and its bridge reconnects); with no bridge, the extension host
// itself is likely down, and reloading the page starts a new one. Individual recovery
// recreates the selected view through its provider; it does not restart extension code.
let pendingAllReload = null;
const HOST_RESTART_KEY = 'handide.pendingHostRestart';
function finishHostRestart(hostId) {
	try {
		const pending = JSON.parse(sessionStorage.getItem(HOST_RESTART_KEY) || 'null');
		if (!pending) return;
		if (Date.now() - pending.started >= 60_000) {
			sessionStorage.removeItem(HOST_RESTART_KEY);
			toast(t('ext.reloadAllFailed', ''));
		} else if (hostId && hostId !== pending.hostId) {
			sessionStorage.removeItem(HOST_RESTART_KEY);
			if (pending.agent) {
				if (state.viewRestored) showView('ai', pending.agent);
				else state.restartedAgent = pending.agent;
			}
			toast(t('ext.reloadedAll'));
		}
	} catch {} // storage may be unavailable in a restricted browser context
}
function reloadAllExtensions() {
	if (pendingAllReload || pendingExtensionReload) return pendingAllReload || pendingExtensionReload;
	closeAgents();
	toast(t('ext.reloadingAll'));
	const agent = state.agents?.find((item) => item.title === partLabel(VIEW_BARS.ai))?.id;
	const resumePolling = !!stopStatePolling;
	stopStatePolling?.();
	pendingAllReload = (async () => {
		try {
			const before = await bridgeCallWith({ timeoutMs: 4000, requestTimeoutMs: 6000 }, 'handide.state');
			if (!before) return location.reload(); // a dead host cannot execute its restart command
			if (!before.hostId) return toast(t('ext.serverRestartNeeded'));
			const restartAgent = before.agent || agent;
			const method = await bridgeCallWith({ timeoutMs: 5000 }, 'handide.restartExtensionHost');
			if (!method?.ok) throw new Error(method?.error ?? 'restart request failed');
			if (method.action === 'reload-window') {
				sessionStorage.setItem(HOST_RESTART_KEY, JSON.stringify({ hostId: before.hostId, started: Date.now(), agent: restartAgent }));
				return location.reload();
			}
			if (method.action !== 'restart-host') throw new Error('unsupported restart method');
			const deadline = Date.now() + 60_000;
			while (Date.now() < deadline) {
				await new Promise((resolve) => setTimeout(resolve, 1000));
				const remaining = deadline - Date.now();
				if (remaining <= 0) break;
				const after = await bridgeCallWith({ timeoutMs: Math.min(2000, remaining), requestTimeoutMs: Math.min(3500, remaining) }, 'handide.state');
				if (after?.hostId && after.hostId !== before.hostId) {
					state.agents = null;
					if (restartAgent) showView('ai', restartAgent);
					return toast(t('ext.reloadedAll'));
				}
			}
			toast(t('ext.reloadAllFailed', ''));
		} catch (err) { toast(t('ext.reloadAllFailed', err?.message ?? '')); }
	})().finally(() => {
		pendingAllReload = null;
		if (resumePolling) startStatePolling();
	});
	return pendingAllReload;
}

let pendingExtensionReload = null;
function reloadExtension(x) {
	if (pendingAllReload) return pendingAllReload;
	if (pendingExtensionReload) return pendingExtensionReload;
	closeAgents();
	toast(t('ext.reloading', x.title));
	pendingExtensionReload = (async () => {
		const r = await bridgeCallWith({ timeoutMs: 60_000 }, 'handide.reloadExtension', { id: x.id, agent: x.agent });
		if (r?.ok && r.status === 'requested') {
			state.agents = null;
			toast(t('ext.reloaded', x.title));
		} else toast(t('ext.reloadFailed', x.title, r?.error ?? ''));
	})().finally(() => { pendingExtensionReload = null; });
	return pendingExtensionReload;
}

// VS Code's marketplace search shows in the Extensions view (primary side bar, hidden on
// the phone), so installing has its own list: search by name (most installed when empty),
// tap to install. The companion queries the editor's gallery and installs through VS Code.
async function showMarketplace() {
	const list = document.getElementById('hd-agents');
	list.style.left = '8px';
	list.style.width = 'calc(100vw - 16px)';
	const results = el('div', { class: 'hd-market-results' });
	const input = el('input', {
		type: 'search',
		class: 'hd-market-search',
		placeholder: t('ext.searchPlaceholder'),
		enterkeyhint: 'search',
		autocapitalize: 'off',
		autocomplete: 'off',
		spellcheck: 'false',
	});
	let seq = 0;
	let timer;
	const search = async () => {
		clearTimeout(timer);
		const mine = ++seq;
		results.replaceChildren(el('p', { class: 'hd-empty' }, t('ext.searching')));
		const items = await bridgeCall('handide.searchExtensions', { query: input.value });
		if (mine !== seq) return; // a newer search is on its way
		if (!items) return results.replaceChildren(el('p', { class: 'hd-empty' }, t('ext.searchFailed')));
		if (!items.length) return results.replaceChildren(el('p', { class: 'hd-empty' }, t('ext.noResults')));
		results.replaceChildren(...items.map(marketRow));
	};
	const form = el('form', { class: 'hd-market-form', onsubmit: (e) => (e.preventDefault(), input.blur(), search()) }, input);
	input.addEventListener('input', () => {
		clearTimeout(timer);
		timer = setTimeout(search, 450);
	});
	list.replaceChildren(
		button({ class: 'hd-agent hd-agent-manage', 'data-agent': 'back' }, el('span', {}, t('action.back')), showInstalled),
		form,
		results,
	);
	list.hidden = false;
	search();
	// Not on touch: the keyboard would cover the list before the user wants to type.
	if (!matchMedia('(pointer: coarse)').matches) input.focus();
}

const compactCount = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

function marketRow(x) {
	const status = el('span', { class: 'hd-market-status' }, x.installed ? t('ext.installedBadge') : t('ext.installAction'));
	const row = button(
		{ class: `hd-agent hd-market-row${x.installed ? ' installed' : ''}`, 'data-market': x.id },
		[
			el('span', { class: 'hd-market-head' }, el('span', { class: 'hd-market-title' }, x.title), status),
			el('small', {}, `${x.publisher} · ${t('ext.installs', compactCount(x.installs))}`),
			x.description ? el('small', { class: 'hd-market-desc' }, x.description) : null,
		],
		async () => {
			if (x.installed || row.classList.contains('busy')) return;
			row.classList.add('busy');
			status.textContent = t('ext.installingBadge');
			const r = await bridgeCallWith({ timeoutMs: 300_000 }, 'handide.installExtension', { id: x.id });
			row.classList.remove('busy');
			if (r?.ok) {
				x.installed = true;
				row.classList.add('installed');
				status.textContent = t('ext.installedBadge');
				state.agents = null; // its views show up in the AI list
				toast(t('ext.installDone', x.title));
			} else {
				status.textContent = t('ext.installAction');
				toast(t('ext.installFailed', x.title, r?.error ?? ''));
			}
		},
	);
	return row;
}

async function openExtensionManager() {
	const list = document.getElementById('hd-agents');
	state.managerStandalone = true;
	list.style.top = `calc(env(safe-area-inset-top) + 8px)`;
	list.style.left = '8px';
	list.style.width = 'calc(100vw - 16px)';
	list.hidden = false;
	await showInstalled();
	setTimeout(() => document.addEventListener('pointerdown', closeAgentsOutside, true));
}

function closeAgentsOutside(e) {
	if (!e.target.closest('#hd-agents, [data-act="agents"]')) closeAgents();
}

function closeAgents() {
	agentPickerGeneration++;
	cancelAgentDrag();
	document.getElementById('hd-agents').hidden = true;
	document.removeEventListener('pointerdown', closeAgentsOutside, true);
}

// ---------------------------------------------------------------- voice input (AI chat)

// The browser's own speech recognition (Chrome: Google's service; Safari: Apple's).
// Final phrases go into the chat input at its cursor; the live transcript shows in a
// pill above it. Tap the mic again, or leave the AI view, to stop.
const voice = { rec: null, interim: '' };

function toggleVoice() {
	if (voice.rec) return stopVoice();
	const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
	if (!Recognition) return toast(t('voice.unsupported'));
	const rec = new Recognition();
	rec.lang = state.config.voiceLang || (navigator.language?.startsWith('ko') ? 'ko-KR' : navigator.language || 'en-US');
	rec.continuous = true;
	rec.interimResults = true;
	rec.onresult = (e) => {
		let interim = '';
		for (let i = e.resultIndex; i < e.results.length; i++) {
			const r = e.results[i];
			if (r.isFinal) insertVoiceText(r[0].transcript.trim());
			else interim += r[0].transcript;
		}
		voice.interim = interim;
		renderVoice();
	};
	rec.onerror = (e) => {
		if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast(t('voice.micDenied'));
		else if (e.error !== 'no-speech' && e.error !== 'aborted') toast(t('voice.error', e.error));
	};
	rec.onend = () => {
		if (voice.rec !== rec) return;
		voice.rec = null;
		voice.interim = '';
		renderVoice();
	};
	voice.rec = rec;
	voice.interim = '';
	try {
		rec.start();
	} catch (err) {
		voice.rec = null;
		toast(t('voice.startFailed', err.message));
	}
	renderVoice();
}

function stopVoice() {
	const rec = voice.rec;
	if (!rec) return;
	rec.stop(); // delivers the last final result, then 'end'
}

function insertVoiceText(text) {
	if (!text) return;
	if (insertIntoAgent(text)) return;
	// No input on screen: the clipboard, to paste where it goes.
	navigator.clipboard?.writeText(text).then(
		() => toast(t('voice.copied', text)),
		() => toast(text),
	);
}

function renderVoice() {
	const listening = !!voice.rec;
	document.querySelector('#hd-viewbar [data-act="voice"]')?.classList.toggle('hd-listening', listening);
	const pill = document.getElementById('hd-voice');
	if (!pill) return;
	pill.hidden = !listening;
	pill.textContent = voice.interim || t('voice.listening');
}

function placeViewbar() {
	const bar = document.getElementById('hd-viewbar');
	if (!bar) return;
	const def = VIEW_BARS[state.view];
	const title = def && visiblePart(def.part) ? document.querySelector(state.selectors.partTitles[def.part]) : null;
	const r = title?.getBoundingClientRect();
	if (!r || r.width < 8 || r.height < 8) {
		bar.hidden = true;
		return;
	}
	if (def.agents) {
		const name = bar.querySelector('.hd-agent-name');
		const label = partLabel(def);
		if (name && label && name.textContent !== label) name.textContent = label;
	}
	const moved = bar.hidden || bar.style.top !== `${r.top}px`;
	bar.hidden = false;
	let width = r.width;
	// The view's own buttons (an extension's gear, new chat…) sit right after the bar, all of
	// them kept: their room comes first, and only the bar's name pill shrinks when short. The
	// title label under the bar takes the bar's width (mobile.css), which starts them after it.
	const actionsSel = state.selectors.partTitleActions?.[def.part];
	if (actionsSel) {
		// Shown buttons only: a lone divider (or none at all) leaves the bar the whole strip.
		const items = [...document.querySelectorAll(`${actionsSel} .action-item`)]
			.filter((a) => !a.querySelector('.separator'))
			.map((a) => a.getBoundingClientRect())
			.filter((b) => b.width > 0);
		const measured = items.length ? Math.max(...items.map((b) => b.right)) - Math.min(...items.map((b) => b.left)) : 0;
		// Short of room, VS Code folds those buttons into its "…" menu, which measures narrower;
		// the widest seen per view is kept so the room stays theirs and they unfold again.
		const key = `${def.part}:${partLabel(def)}`;
		const actions = (state.titleActions[key] = Math.max(state.titleActions[key] ?? 0, measured));
		width = Math.max(0, Math.floor(r.width - actions));
		// Less the strip's own left padding, which comes before the label.
		const pad = parseFloat(getComputedStyle(title).paddingLeft) || 0;
		const labelWidth = `${Math.max(0, width - pad)}px`;
		// Only when it changes: the page's mutation observer calls this again for every write.
		if (title.style.getPropertyValue('--hd-viewbar-width') !== labelWidth) title.style.setProperty('--hd-viewbar-width', labelWidth);
	}
	bar.style.top = `${r.top}px`;
	bar.style.left = `${r.left}px`;
	bar.style.width = `${width}px`;
	bar.style.height = `${r.height}px`;
	if (moved && def.side === 'bottom') placeFab();
}

// Bounded, per-browser history survives reloads. Storage may be disabled on a phone;
// notifications must still work in that case, with an in-memory history.
const NOTIFICATION_KEY = 'handide.notifications';
const NOTIFICATION_LIMIT = 100;
let notificationHistory = [];
let notificationStorage = true;
let pushHistory = [];
let historyRevision = 0;
const PUSH_HISTORY_CACHE = 'handide-notification-history';
const PUSH_HISTORY_PATH = '/__handide/notification-history.json';
const validNotifications = (saved) => Array.isArray(saved) ? saved.filter((n) => n && typeof n.text === 'string' && Number.isFinite(n.at) && Math.abs(n.at) <= 8.64e15).slice(0, NOTIFICATION_LIMIT) : [];
function readNotificationHistory() {
	if (!notificationStorage) return notificationHistory;
	try {
		const saved = JSON.parse(localStorage.getItem(NOTIFICATION_KEY) || '[]');
		notificationHistory = validNotifications(saved);
	} catch {}
	return notificationHistory;
}

// Pushes can arrive while this page is closed. The service worker keeps those in
// its own cache, which this page merges with in-app notifications for display.
async function loadPushHistory() {
	const revision = historyRevision;
	try {
		const cache = await caches.open(PUSH_HISTORY_CACHE);
		const response = await cache.match(PUSH_HISTORY_PATH);
		const saved = validNotifications(response ? await response.json() : []);
		if (revision !== historyRevision) return;
		pushHistory = saved;
		renderNotificationHistory();
	} catch {} // cache storage is unavailable on an insecure origin or in some private tabs
}

function recordNotification(text, detail = '') {
	notificationHistory = [{ text: String(text), detail: String(detail), at: Date.now() }, ...readNotificationHistory()].slice(0, NOTIFICATION_LIMIT);
	try { localStorage.setItem(NOTIFICATION_KEY, JSON.stringify(notificationHistory)); } catch { notificationStorage = false; }
	renderNotificationHistory(false);
}

const notificationMail = { settings: null, sending: false };
function notificationEntries(read = true) {
	return [...(read ? readNotificationHistory() : notificationHistory), ...pushHistory].sort((a, b) => b.at - a.at).slice(0, NOTIFICATION_LIMIT);
}

function exportNotificationHistory() {
	const report = notificationReport(notificationEntries());
	const url = URL.createObjectURL(new Blob([report.text], { type: 'text/plain;charset=utf-8' }));
	const link = el('a', { href: url, download: report.filename });
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function savedNotificationRecipient() {
	try { return localStorage.getItem('handide.notificationEmail') || ''; } catch { return ''; }
}

function saveNotificationRecipient() {
	const input = document.getElementById('hd-notification-email');
	input.value = input.value.trim();
	if (!input.reportValidity()) return false;
	try { localStorage.setItem('handide.notificationEmail', input.value); } catch {}
	return true;
}

async function loadNotificationMailSettings() {
	const result = await api(`${BASE}notifications/mail`).catch(() => null);
	if (!result?.ok) return;
	notificationMail.settings = result;
	setNotificationMailStatus(result.configured ? 'notifications.senderReady' : 'notifications.senderNeeded');
}

function setNotificationMailStatus(key) {
	const status = document.getElementById('hd-notification-mail-status');
	if (status) { status.dataset.i18n = key; status.textContent = t(key); }
}

async function sendNotificationHistory() {
	if (notificationMail.sending || !saveNotificationRecipient()) return;
	if (!notificationMail.settings?.configured) return showNotificationSender();
	const entries = notificationEntries();
	if (!entries.length) return;
	const to = document.getElementById('hd-notification-email').value;
	notificationMail.sending = true;
	renderNotificationHistory(false);
	setNotificationMailStatus('notifications.sending');
	try {
		const result = await api(`${BASE}notifications/mail`, { method: 'POST', body: { to, entries } });
		setNotificationMailStatus(result?.ok ? 'notifications.sent' : result?.error === 'authentication-failed' ? 'notifications.authFailed' : 'notifications.mailFailed');
	} catch { setNotificationMailStatus('notifications.mailFailed'); }
	finally {
		notificationMail.sending = false;
		renderNotificationHistory(false);
	}
}

function showNotificationSender() {
	const settings = notificationMail.settings || {};
	const field = (name, key, type, value, attrs = {}) => el('label', {},
		el('span', {}, t(`notifications.${key}`)),
		el('input', { name, type, value, required: true, ...attrs }));
	const error = el('p', { class: 'hd-mail-error', role: 'status' });
	const submit = el('button', { type: 'submit', class: 'hd-notice-open' }, t('notifications.save'));
	const form = el('form', { class: 'hd-mail-settings', onsubmit: async (event) => {
		event.preventDefault();
		if (submit.disabled) return;
		submit.disabled = true;
		const data = new FormData(form);
		try {
			const result = await api(`${BASE}notifications/mail/settings`, { method: 'POST', body: {
				host: String(data.get('host')).trim(), port: Number(data.get('port')), secure: data.get('security') === 'tls',
				from: String(data.get('from')).trim(), user: String(data.get('user')).trim(), password: String(data.get('password')),
			} });
			if (!result?.ok) { error.textContent = t('notifications.settingsFailed'); return; }
			notificationMail.settings = result;
			setNotificationMailStatus('notifications.senderReady');
			close();
		} catch { error.textContent = t('notifications.settingsFailed'); }
		finally { submit.disabled = false; }
	} },
		field('from', 'from', 'email', settings.from || '', { autocomplete: 'email' }),
		field('host', 'host', 'text', settings.host || '', { autocapitalize: 'off', spellcheck: 'false', placeholder: 'smtp.example.com' }),
		field('port', 'port', 'number', settings.port || 465, { min: 1, max: 65535, inputmode: 'numeric' }),
		el('label', {}, el('span', {}, t('notifications.security')),
			el('select', { name: 'security' }, el('option', { value: 'tls', selected: settings.secure !== false }, 'TLS (465)'), el('option', { value: 'starttls', selected: settings.secure === false }, 'STARTTLS (587)'))),
		field('user', 'user', 'text', settings.user || '', { autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false' }),
		field('password', 'password', 'password', '', { autocomplete: 'new-password', required: !settings.passwordSet, placeholder: settings.passwordSet ? t('notifications.passwordKeep') : '' }),
		error, el('div', { class: 'hd-sheet-actions' }, submit));
	const close = showNotice(el('strong', {}, t('notifications.sender')), form);
}

function buildNotificationHistory() {
	return el('div', { class: 'hd-notification-history' },
		el('span', { class: 'hd-settings-label hd-settings-next', 'data-i18n': 'notifications.title' }, t('notifications.title')),
		el('button', { id: 'hd-notification-open', type: 'button', 'aria-controls': 'hd-notification-history', onclick: openNotificationHistory },
			icon('history'), el('span', { id: 'hd-notification-count' }), icon('chevron-right')));
}

function openNotificationHistory() {
	document.activeElement?.blur?.();
	document.getElementById('hd-notification-history').hidden = false;
	renderNotificationHistory();
	loadPushHistory();
	loadNotificationMailSettings();
}

function closeNotificationHistory() {
	document.getElementById('hd-notification-history').hidden = true;
}

function buildNotificationWindow() {
	return el('section', { id: 'hd-notification-history', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'hd-notification-title' },
		el('div', { class: 'hd-notification-head' },
			el('strong', { id: 'hd-notification-title', 'data-i18n': 'notifications.title' }, t('notifications.title')),
			el('button', { type: 'button', class: 'hd-icon-btn', 'aria-label': t('aria.close'), 'data-i18n-aria': 'aria.close', onclick: closeNotificationHistory }, icon('close'))),
			el('div', { class: 'hd-notification-toolbar' },
				el('button', { type: 'button', 'data-history-action': 'export', 'data-i18n': 'notifications.export', onclick: exportNotificationHistory }, t('notifications.export')),
				el('button', { type: 'button', 'data-history-action': 'email', 'data-i18n': 'notifications.email', onclick: sendNotificationHistory }, t('notifications.email')),
				el('button', { type: 'button', 'data-history-action': 'clear', 'data-i18n': 'notifications.clear', onclick: async () => {
					historyRevision++;
					notificationHistory = [];
					pushHistory = [];
					try { localStorage.removeItem(NOTIFICATION_KEY); } catch { notificationStorage = false; }
					renderNotificationHistory(false);
					try { const cache = await caches.open(PUSH_HISTORY_CACHE); await cache.delete(PUSH_HISTORY_PATH); } catch {}
				} }, t('notifications.clear'))),
			el('form', { class: 'hd-notification-recipient', onsubmit: (event) => { event.preventDefault(); if (saveNotificationRecipient()) toast(t('notifications.recipientSaved')); } },
				el('label', { for: 'hd-notification-email', 'data-i18n': 'notifications.recipient' }, t('notifications.recipient')),
				el('div', {}, el('input', { id: 'hd-notification-email', type: 'email', required: true, inputmode: 'email', autocomplete: 'email', autocapitalize: 'off', value: savedNotificationRecipient(), placeholder: 'name@example.com' }),
					el('button', { type: 'submit', 'data-i18n': 'notifications.save' }, t('notifications.save')))),
			el('div', { class: 'hd-notification-mail' }, el('small', { id: 'hd-notification-mail-status', role: 'status', 'data-i18n': 'notifications.senderNeeded' }, t('notifications.senderNeeded')),
				el('button', { type: 'button', 'data-i18n': 'notifications.sender', onclick: showNotificationSender }, t('notifications.sender'))),
			el('ol', { id: 'hd-notification-list' }),
	);
}

function renderNotificationHistory(read = true) {
	const list = document.getElementById('hd-notification-list');
	if (!list) return;
	const entries = notificationEntries(read);
	document.getElementById('hd-notification-count').textContent = t('notifications.recent', entries.length);
	for (const button of document.querySelectorAll('[data-history-action]')) button.disabled = !entries.length || notificationMail.sending;
	list.replaceChildren(...(entries.length ? entries.map((n) =>
		el('li', {}, el('span', {}, n.text), n.detail ? el('small', {}, n.detail) : null,
			el('time', { datetime: new Date(n.at).toISOString() }, new Date(n.at).toLocaleString(lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))),
	) : [el('li', { class: 'hd-notification-empty' }, t('notifications.empty'))]));
}
window.addEventListener('storage', (e) => (e.key === NOTIFICATION_KEY || e.key === null) && renderNotificationHistory());

const alertTimers = new Map();
function dismissAlert(id) {
	clearTimeout(alertTimers.get(id));
	alertTimers.delete(id);
	const box = document.getElementById(id);
	if (box) box.hidden = true;
}

function showAlert(id, text, { detail = '', historyText = text, action, button, duration = 5000 } = {}) {
	const box = document.getElementById(id);
	if (!box) return;
	dismissAlert(id);
	recordNotification(historyText, detail);
	const content = el(action ? 'button' : 'div', { class: 'hd-alert-content', ...(action ? { type: 'button', onclick: () => { dismissAlert(id); action(); } } : {}) },
		el('span', {}, text), detail ? el('small', {}, detail) : null);
	const extra = button ? el('button', { type: 'button', class: 'hd-alert-btn', onclick: () => { dismissAlert(id); button[1](); } }, button[0]) : null;
	box.replaceChildren(content, ...(extra ? [extra] : []), el('button', { type: 'button', class: 'hd-alert-close', 'aria-label': t('aria.close'), 'data-i18n-aria': 'aria.close', onclick: () => dismissAlert(id) }, icon('close')));
	box.dataset.expires = String(Date.now() + duration);
	box.hidden = false;
	alertTimers.set(id, setTimeout(() => dismissAlert(id), duration));
}

// A suspended phone may resume before its overdue timers run.
function expireAlerts() {
	for (const id of alertTimers.keys()) if (Number(document.getElementById(id)?.dataset.expires) <= Date.now()) dismissAlert(id);
}
window.addEventListener('pageshow', expireAlerts);
document.addEventListener('visibilitychange', () => !document.hidden && expireAlerts());

function toast(text) {
	showAlert('hd-toast', text);
}

// ---------------------------------------------------------------- viewport

// VS Code sizes the workbench from window.innerHeight (visualViewport.height on
// iOS). Report the space between the top inset and our bottom bar, and push the
// workbench below the inset. Nothing inside VS Code is modified.
const vv = window.visualViewport;
const vvHeightDesc = vv && Object.getOwnPropertyDescriptor(Object.getPrototypeOf(vv), 'height');
const realViewportHeight = () => (vvHeightDesc ? vvHeightDesc.get.call(vv) : document.documentElement.clientHeight);
let reservedTop = 0;
let reservedBottom = 0;

function installViewportShim() {
	const available = () => Math.max(200, Math.round(realViewportHeight() - reservedTop - reservedBottom));
	Object.defineProperty(window, 'innerHeight', { configurable: true, get: available });
	if (vv && vvHeightDesc) Object.defineProperty(vv, 'height', { configurable: true, get: available });
}

function relayout() {
	const root = document.getElementById('hd-root');
	const height = realViewportHeight();
	const offset = vv?.offsetTop || 0;
	// Keep the bottom bar glued to the visible area, even when the keyboard only
	// shrinks or pans the visual viewport (Android default, iOS).
	const rootH = root.getBoundingClientRect().height;
	root.style.top = `${Math.round(offset + height - rootH)}px`;
	reservedTop = document.getElementById('hd-safe').getBoundingClientRect().height;
	reservedBottom = rootH;
	const style = document.documentElement.style;
	style.setProperty('--hd-top', `${Math.round(offset + reservedTop)}px`);
	style.setProperty('--hd-bottom', `${Math.round(rootH)}px`);
	placeFab();
	window.dispatchEvent(new Event('resize'));
	requestAnimationFrame(placeViewbar);
}

function isTyping() {
	const a = document.activeElement;
	return !!a && (a.id === 'hd-term-text' || a.matches?.(state.selectors.textInputs));
}

// Accessory keys follow the soft keyboard: a text input has focus *and* the visible
// area shrank. Focus alone is not enough: VS Code focuses the editor by itself, which
// raises no keyboard, and Android's back button hides the keyboard but keeps the focus.
// The keyboard-free height is the largest one seen at the current width.
let fullHeight = 0;
let fullHeightWidth = 0;
function updateKeys() {
	const h = realViewportHeight();
	const w = document.documentElement.clientWidth;
	if (w !== fullHeightWidth) {
		fullHeightWidth = w;
		fullHeight = 0;
	}
	fullHeight = Math.max(fullHeight, h);
	const on = isTyping() && h < fullHeight - 150;
	if (on === state.keysOn) return relayout();
	state.keysOn = on;
	render();
}

function onFocusIn(e) {
	// The terminal itself mangles composed text (Korean…) on phones: typing goes to the box.
	if (termInputShown() && e.target.classList?.contains('xterm-helper-textarea')) return document.getElementById('hd-term-text').focus();
	if (e.target.matches?.(state.selectors.textInputs)) state.lastInput = e.target;
	updateKeys();
}

function onFocusOut() {
	setTimeout(updateKeys, 50);
}

// ---------------------------------------------------------------- keyboard on return
//
// iOS gives the focus back to the field that had it when the app went to the home screen,
// and a panel (Claude Code's input) focuses its own field when it loads: either way the
// keyboard comes up. That is only wanted while writing: a field with text in it, or a
// cursor in a file. Otherwise the focus is let go on leaving, and a field focused by
// itself right after coming back (or a fresh start) is let go once.
const EDITABLE =
	'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]):not([type=file]), textarea, [contenteditable]:not([contenteditable="false"])';

function deepFocus() {
	const frames = [];
	let a = document.activeElement;
	while (a?.tagName === 'IFRAME') {
		frames.push(a);
		let inner = null;
		try {
			inner = a.contentDocument?.activeElement; // webviews served by handide are same-origin
		} catch {}
		if (!inner || inner === a.contentDocument.body) break;
		a = inner;
	}
	return { el: a, frames };
}

function idleField(a) {
	if (!a || a.tagName === 'IFRAME' || !a.matches?.(EDITABLE)) return false;
	if (a.id === 'hd-term-text') return !a.value.trim();
	// The code editor: a cursor in a file counts as writing.
	if (a.closest('.part.editor') && a.closest('.monaco-editor') && !a.closest('.monaco-inputbox')) return false;
	const editor = a.closest('.monaco-editor'); // chat inputs are editors too: their text is in the view
	if (editor) return !editor.querySelector('.view-lines')?.textContent.trim();
	if ('value' in a && typeof a.value === 'string') return !a.value.trim();
	return !a.textContent.trim();
}

function letGoOfIdleField() {
	const { el: a, frames } = deepFocus();
	if (!idleField(a)) return false;
	a.blur?.();
	for (const f of frames.reverse()) f.blur?.();
	document.activeElement?.blur?.();
	return true;
}

let returnGuard = 0;
function guardReturn(ms) {
	clearInterval(returnGuard);
	const until = Date.now() + ms;
	const stop = () => clearInterval(returnGuard);
	document.addEventListener('pointerdown', stop, { once: true, capture: true }); // the user's own tap wins
	returnGuard = setInterval(() => {
		if (Date.now() > until || letGoOfIdleField()) stop(); // once: a tap into a webview is not seen here
	}, 250);
}

function installReturnFocus() {
	const leave = () => {
		clearInterval(returnGuard);
		letGoOfIdleField();
	};
	document.addEventListener('visibilitychange', () => (document.hidden ? leave() : guardReturn(1500)));
	window.addEventListener('pagehide', leave);
	window.addEventListener('pageshow', (e) => e.persisted && guardReturn(1500));
	guardReturn(8000); // a fresh start from the home screen: panels load and focus for a while
}

// ---------------------------------------------------------------- UI

function button(attrs, children, onPress) {
	const b = el('button', { type: 'button', tabindex: '-1', ...attrs }, children);
	// Keep focus (and the soft keyboard) on the editor when tapping our bars.
	b.addEventListener('pointerdown', (e) => e.preventDefault());
	b.addEventListener('mousedown', (e) => e.preventDefault());
	onTap(b, () => onPress());
	return b;
}

function build() {
	const keys = el('div', { id: 'hd-keys' });
	const accessory = [...new Set([...state.config.accessoryKeys.filter((n) => n !== 'menu'), 'copy', 'paste'])];
	for (const name of ['menu', ...accessory]) {
		const def = KEY_DEFS[name];
		if (!def) continue;
		const face = def.label && !def.icon ? el('span', { 'data-i18n': def.label }, t(def.label)) : icon(def.icon);
		keys.append(button({ 'data-key': name, 'aria-label': name }, face, () => pressKey(name, def)));
	}
	keys.append(button({ 'data-key': 'hideKeyboard', 'aria-label': t('aria.hideKeyboard'), 'data-i18n-aria': 'aria.hideKeyboard' }, icon('chevron-down'), () => document.activeElement?.blur?.()));

	const insecure = el('div', { id: 'hd-insecure', hidden: window.isSecureContext },
		el('span', { 'data-i18n': 'notice.insecure' }, t('notice.insecure')),
		el('button', { type: 'button', 'aria-label': t('aria.close'), 'data-i18n-aria': 'aria.close', onclick: () => { insecure.hidden = true; relayout(); } }, icon('close')));
	const network = el(
		'div',
		{ id: 'hd-network', hidden: true, role: 'status', 'aria-live': 'polite' },
		el('span', { 'data-i18n': 'notice.offline' }, t('notice.offline')),
		// Not a reload: a new page starts new extension hosts, and the agents' work in
		// the kept ones would not be on it. VS Code reconnects this page by itself.
		el('button', { type: 'button', id: 'hd-network-retry', 'data-i18n': 'action.reconnect' }, t('action.reconnect')),
		el('button', { type: 'button', id: 'hd-network-close', 'aria-label': t('aria.close'), 'data-i18n-aria': 'aria.close' }, icon('close')),
	);
	const notice = el('div', { id: 'hd-trust', hidden: true });
	const root = el('div', { id: 'hd-root' }, insecure, network, notice, buildTermInput(), keys);

	const fab = el('button', { id: 'hd-fab', type: 'button', tabindex: '-1', 'aria-label': t('aria.menu'), 'data-i18n-aria': 'aria.menu' }, icon('menu'));
	installFab(fab);

	const tiles = el('div', { id: 'hd-menu-grid' });
	for (const name of state.config.menu.filter((n) => n !== 'pc')) {
		const def = MENU_DEFS[name];
		if (!def) continue;
		tiles.append(button({ class: 'hd-tile', 'data-item': name, 'aria-label': t(def.label), 'data-i18n-aria': def.label }, [icon(def.icon), el('span', { 'data-i18n': def.label }, t(def.label))], () => pressMenu(name)));
	}
	const menu = el(
		'section',
		{ id: 'hd-menu', 'aria-label': t('aria.menu'), 'data-i18n-aria': 'aria.menu' },
		el('span', { class: 'hd-grip', 'aria-hidden': 'true' }),
		el(
			'div',
			{ id: 'hd-menu-head' },
			button({ id: 'hd-title', 'aria-label': t('aria.quickOpen'), 'data-i18n-aria': 'aria.quickOpen' }, [el('span', { id: 'hd-title-text' }, 'handide'), el('small', { id: 'hd-menu-folder' })], () => {
				closeMenu();
				runAction('quickOpen');
			}),
			button({ class: 'hd-icon-btn', 'aria-label': t('aria.camera'), 'data-i18n-aria': 'aria.camera', 'data-act': 'camera', hidden: !iconOn('camera') }, icon('device-camera'), () => {
				closeMenu();
				openCameraScreen();
			}),
			button({ class: 'hd-icon-btn', 'aria-label': t('aria.settings'), 'data-i18n-aria': 'aria.settings', 'data-act': 'settings', 'aria-expanded': 'false' }, icon('gear'), toggleSettings),
			button({ class: 'hd-icon-btn', 'aria-label': t('aria.save'), 'data-i18n-aria': 'aria.save', 'data-act': 'save' }, icon('save'), () => runAction('save')),
			button({ class: 'hd-icon-btn', 'aria-label': t('aria.close'), 'data-i18n-aria': 'aria.close', 'data-act': 'close' }, icon('close'), closeMenu),
		),
		el('div', { id: 'hd-devices', hidden: true }),
		buildSettings(),
		tiles,
	);
	loadScreenStatus();
	const menuScrim = el('div', { id: 'hd-menu-scrim', onclick: closeMenu });

	const drawer = el(
		'aside',
		{ id: 'hd-drawer', 'aria-label': t('aria.files'), 'data-i18n-aria': 'aria.files' },
		el('div', { id: 'hd-drawer-head' }),
		el('div', { id: 'hd-drawer-body' }),
	);
	const scrim = el('div', { id: 'hd-scrim', onclick: closeDrawer });

	const viewbar = el('div', { id: 'hd-viewbar', hidden: true });

	const sheet = el(
		'form',
		{ id: 'hd-sheet', hidden: true },
		el('textarea', { rows: '4', placeholder: t('sheet.placeholder'), 'data-i18n-ph': 'sheet.placeholder', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' }),
		el(
			'div',
			{ class: 'hd-sheet-actions' },
			el('button', { type: 'button', 'data-act': 'cancel', 'data-i18n': 'action.cancel', onclick: closeInputSheet }, t('action.cancel')),
			// Use the same pointer tap path as the other controls: WebKit may suppress
			// the synthesized click after pointerdown keeps focus in the textarea.
			el('button', { type: 'submit', 'data-i18n': 'action.insert', onclick: () => sheet.requestSubmit() }, t('action.insert')),
		),
	);
	// Tapping the buttons must not take the focus (and the keyboard) from the text box.
	for (const b of sheet.querySelectorAll('button')) b.addEventListener('pointerdown', (e) => e.preventDefault());
	const imageInput = el('input', { id: 'hd-image-input', type: 'file', accept: 'image/*', hidden: true });
	imageInput.addEventListener('change', () => {
		const file = imageInput.files?.[0];
		imageInput.value = '';
		uploadImage(file);
	});
	const fileInput = el('input', { id: 'hd-file-input', type: 'file', hidden: true });
	fileInput.addEventListener('change', () => {
		const file = fileInput.files?.[0];
		fileInput.value = '';
		uploadImage(file);
	});
	const galleryBox = el(
		'div',
		{ id: 'hd-gallery', hidden: true, role: 'dialog', 'aria-label': t('action.gallery') },
		el(
			'div',
			{ class: 'hd-gallery-head' },
			el('button', { class: 'hd-icon-btn', type: 'button', 'aria-label': t('aria.close'), onclick: closeGallery }, icon('close')),
			el('strong', { 'data-i18n': 'action.gallery' }, t('action.gallery')),
			el('button', { class: 'hd-icon-btn', type: 'button', 'aria-label': t('aria.uploadImage'), onclick: () => (closeGallery(), chooseImage()) }, icon('add')),
		),
		el('div', { class: 'hd-gallery-grid' }),
		el(
			'div',
			{ class: 'hd-gallery-view', hidden: true },
			el(
				'div',
				{ class: 'hd-gallery-view-head' },
				el('button', { class: 'hd-icon-btn', type: 'button', 'aria-label': t('aria.close'), onclick: closeGalleryView }, icon('arrow-left')),
				el('small', {}),
			),
			el('img', { draggable: 'false' }),
			el('div', { class: 'hd-gallery-view-name' }),
			el(
				'div',
				{ class: 'hd-gallery-actions' },
				...[
					['send', 'gallery.use', 'use'],
					['export', 'gallery.share', 'share'],
					['link', 'gallery.link', 'link'],
					['star-empty', 'gallery.favorite', 'favorite'],
					['edit', 'gallery.rename', 'rename'],
					['copy', 'gallery.copyPath', 'path'],
					['file-media', 'gallery.copyImage', 'image'],
					['go-to-file', 'gallery.open', 'open'],
					['trash', 'aria.deleteImage', 'delete'],
				].map(([iconName, key, action]) => el('button', { type: 'button', 'data-gallery-act': action, onclick: () => galleryAction(action) }, icon(iconName), el('span', { 'data-i18n': key }, t(key)))),
			),
		),
	);
	const toastEl = el('div', { id: 'hd-toast', class: 'hd-alert', hidden: true, role: 'status' });
	const voicePill = el('div', { id: 'hd-voice', hidden: true, role: 'status', 'aria-live': 'polite', onclick: stopVoice });
	const uploadPill = el('div', { id: 'hd-upload', class: 'hd-alert', role: 'status', hidden: true, 'aria-live': 'polite' });
	const awayPill = el('div', { id: 'hd-away', class: 'hd-alert', role: 'status', hidden: true, 'aria-live': 'polite' });
	const agents = el('div', { id: 'hd-agents', hidden: true, role: 'menu', 'aria-label': t('aria.agents'), 'data-i18n-aria': 'aria.agents' });
	const safe = el('div', { id: 'hd-safe', 'aria-hidden': 'true' });

	document.body.append(safe, viewbar, agents, root, fab, menuScrim, menu, scrim, drawer, sheet, imageInput, fileInput, galleryBox, buildNotificationWindow(), toastEl, voicePill, el('div', { id: 'hd-alerts' }, uploadPill, awayPill));
	renderDrawer();
}

// Mobile browsers suspend sockets in the background and may keep reporting
// navigator.onLine=true while switching Wi-Fi/cellular networks. Probe our own
// origin, surface the failure, and let VS Code perform its normal reconnect.
function watchNetwork() {
	const banner = document.getElementById('hd-network');
	let probing = false;
	let failures = 0;
	let dismissed = false;
	const show = (online) => {
		if (state.networkOnline && !online) recordNotification(t('notice.offline'));
		if (online) dismissed = false;
		state.networkOnline = online;
		banner.hidden = online || dismissed;
		requestAnimationFrame(relayout);
	};
	document.getElementById('hd-network-close').onclick = () => {
		dismissed = true;
		banner.hidden = true;
		relayout();
	};
	const probe = async () => {
		if (probing || document.visibilityState === 'hidden') return;
		probing = true;
		try {
			const res = await fetch(`${BASE}health?at=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
			if (!res.ok) throw new Error(String(res.status));
			const recovered = !state.networkOnline;
			failures = 0;
			show(true);
			if (recovered && state.bridge) refreshState();
		} catch {
			failures++;
			if (failures >= 2 || !navigator.onLine) show(false);
		} finally {
			probing = false;
		}
	};
	window.addEventListener('offline', () => {
		failures = 2;
		show(false);
	});
	document.getElementById('hd-network-retry').onclick = () => {
		toast(t('network.retrying'));
		failures = 0;
		probe();
	};
	window.addEventListener('online', probe);
	document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && probe());
	setInterval(probe, 5000);
	probe();
}

// ---------------------------------------------------------------- work from a page that is gone

// The proxy keeps an extension host running while its page is away (proxy/sessions.mjs).
// The same page rejoins it when it comes back. When the browser discarded the page
// instead, this new page has new extension hosts: it lists the agents still working in
// the old one, and once one is done (or needs an answer) opens that session here, so
// what it did is on screen, and the old extension host is let go.
const awayWork = { notified: new Set(), opened: new Set(), asked: new Set(), timer: 0 };

/**
 * A Claude agent still working in a page this phone replaced (`mine`): take it over now
 * (the step it is on is cut off; proxy/sessions.mjs ends the old CLI first) or once it is done.
 */
function askTakeOver(a) {
	awayWork.asked.add(a.sessionId);
	const name = a.kind === 'claude' ? 'Claude' : a.kind;
	const close = showNotice(
		el('strong', {}, t('away.askTitle', name)),
		a.name ? el('p', {}, el('small', {}, a.name)) : '',
		el('p', {}, t('away.askBody')),
		el(
			'div',
			{ class: 'hd-sheet-actions' },
			el('button', { type: 'button', onclick: () => close() }, t('away.whenDone')),
			el('button', { type: 'button', class: 'hd-notice-open', onclick: () => { close(); openAwayWork(a); } }, t('away.takeNow')),
		),
	);
}

async function watchAwayWork() {
	clearTimeout(awayWork.timer);
	let agents = [];
	if (document.visibilityState === 'visible' && state.bridge) {
		const r = await api(`${BASE}sessions`).catch(() => null);
		agents = (r?.agents ?? []).filter((a) => !awayWork.opened.has(a.sessionId));
	}
	const name = (a) => (a.kind === 'claude' ? 'Claude' : a.kind);
	const ready = agents.find((a) => a.status !== 'busy');
	const shown = ready ?? agents[0];
	if (!shown) dismissAlert('hd-away');
	else {
		const id = `${shown.sessionId}:${shown.status}`;
		if (!awayWork.notified.has(id)) {
			awayWork.notified.add(id); // a poll must not resurrect a dismissed or expired alert
			const key = shown.status === 'busy' ? 'away.busy' : shown.status === 'idle' ? 'away.done' : 'away.waiting';
			showAlert('hd-away', t(key, name(shown)), {
				detail: shown.name || '',
				action: () => shown.status !== 'busy' ? openAwayWork(shown) : shown.mine ? askTakeOver(shown) : toast(t('away.stillBusy')),
			});
		}
	}
	// Done (or waiting for an answer the old page can no longer show): open it here,
	// unless the user is typing.
	for (const a of agents) {
		if (a === ready && !state.keysOn) openAwayWork(a);
	}
	// Still working in a page this phone replaced: ask once, now or when it is done.
	const working = agents.find((a) => a.mine && a.status === 'busy' && !awayWork.asked.has(a.sessionId));
	if (working && !state.keysOn && !document.getElementById('hd-notice')) askTakeOver(working);
	awayWork.timer = setTimeout(watchAwayWork, agents.length ? 5000 : 30_000);
}

async function openAwayWork(a) {
	if (awayWork.opened.has(a.sessionId)) return;
	awayWork.opened.add(a.sessionId);
	dismissAlert('hd-away');
	// The old CLI ends first: one process per conversation.
	await api(`${BASE}sessions/release`, { method: 'POST', body: { session: a.session } }).catch(() => null);
	const r = await api(`${BASE}bridge/call`, { method: 'POST', body: { command: 'claude-vscode.editor.open', args: [a.sessionId], timeoutMs: 30_000 } }).catch((err) => ({ ok: false, error: err.message }));
	if (!r?.ok) return toast(t('away.openFailed', r?.error ?? ''));
	showView('ai');
	toast(t('away.opened', 'Claude'));
}

function pressKey(name, def) {
	if (def.input && termInputUsable()) return toggleTermInput();
	if (termInputFocused() && pressTermKey(def)) return;
	if (def.menu) return openMenu();
	if (def.clipboard === 'copy') return copySelection();
	if (def.clipboard === 'paste') return pasteClipboard();
	if (def.sticky) {
		state.sticky[def.sticky] = !state.sticky[def.sticky];
		render();
		return;
	}
	if (def.input) return openInputSheet();
	if (def.action) return runAction(def.action);
	const cursorCommand = { ArrowLeft: 'cursorLeft', ArrowRight: 'cursorRight', ArrowUp: 'cursorUp', ArrowDown: 'cursorDown' }[def.key];
	const target = focusTarget();
	if (cursorCommand && state.bridge && target.closest?.(`${state.selectors.parts.editor} .monaco-editor`)) {
		const mods = consumeSticky();
		if (!mods.ctrlKey && !mods.altKey) return bridgeCall(cursorCommand + (mods.shiftKey ? 'Select' : ''));
		return sendKey({ key: def.key, keyCode: def.keyCode, ...mods, target });
	}
	sendKey({ key: def.key, keyCode: def.keyCode, ...consumeSticky() });
}

async function copySelection() {
	const selected = window.getSelection()?.toString() || '';
	if (selected) {
		try {
			await navigator.clipboard.writeText(selected);
			return toast(t('clip.copiedSelection'));
		} catch {}
	}
	// Monaco stores its selection outside the normal DOM Selection.
	const target = focusTarget();
	sendKey({ key: 'c', code: 'KeyC', keyCode: 67, ...(APPLE ? { metaKey: true } : { ctrlKey: true }), target });
	toast(t(target?.tagName === 'IFRAME' ? 'clip.iframeCopy' : 'clip.copiedSelection'));
}

async function pasteClipboard() {
	let text;
	try {
		text = await navigator.clipboard.readText();
	} catch {
		return openInputSheet();
	}
	if (!text) return toast(t('clip.empty'));
	const target = focusTarget();
	if (target?.tagName === 'IFRAME') return toast(t('clip.iframePaste'));
	pasteInto(target, text);
	toast(t('clip.pasted'));
}

function render() {
	const root = document.getElementById('hd-root');
	if (!root) return;
	const sheetOpen = !document.getElementById('hd-sheet').hidden;
	root.dataset.keys = state.keysOn && !sheetOpen ? '1' : '';
	const termBar = document.getElementById('hd-term-input');
	termBar.hidden = !termInputShown();
	if (termBar.hidden && termInputFocused()) document.activeElement.blur();
	document.documentElement.dataset.hdView = state.view;
	rememberView();
	document.getElementById('hd-fab').hidden = state.keysOn || state.drawerOpen || state.menuOpen || sheetOpen;
	for (const b of document.querySelectorAll('#hd-menu [data-item]')) b.classList.toggle('active', MENU_DEFS[b.dataset.item]?.view === state.view);
	for (const b of root.querySelectorAll('[data-key]')) {
		const def = KEY_DEFS[b.dataset.key];
		b.classList.toggle('active', !!(def?.sticky && state.sticky[def.sticky]));
	}
	const preview = document.getElementById('hd-preview');
	if (preview) {
		const hidden = !state.previewOpen || state.view !== 'editor';
		// A hidden preview keeps its page loaded: it is told, so handremote can let go of a
		// PC window it laid out for the phone (and take it again when shown).
		if (preview.hidden !== hidden) {
			// The page's own origin: handremote at its own address is on another port.
			const frame = preview.querySelector('iframe');
			let origin = location.origin;
			try {
				origin = new URL(frame.src).origin;
			} catch {}
			// Closed, the frame is about:blank (origin "null"): nobody to tell, and posting to
			// "null" throws, which left the closed preview on screen.
			if (origin !== 'null') {
				try {
					frame?.contentWindow?.postMessage({ handide: 'preview', visible: !hidden }, origin);
				} catch {}
			}
		}
		preview.hidden = hidden;
	}
	renderViewbar();
	if (state.view !== 'ai') {
		stopVoice();
		closeAgents();
	}
	requestAnimationFrame(relayout);
}

// The active file, from VS Code's own window title ("● name - folder - …"):
// shown in the menu sheet, and as a dot on the floating button while unsaved.
function watchTitle() {
	const update = () => {
		const [first] = document.title.split(' - ');
		const dirty = first.startsWith('●');
		const name = first.replace(/^●\s*/, '').trim();
		const known = name && !/Visual Studio Code/.test(name);
		const text = document.getElementById('hd-title-text');
		text.textContent = known ? name : state.folder?.name ?? 'handide';
		text.classList.toggle('dirty', dirty);
		document.getElementById('hd-fab').classList.toggle('dirty', dirty);
	};
	new MutationObserver(update).observe(document.querySelector('title') || document.head, { childList: true, subtree: true, characterData: true });
	update();
}

// VS Code defines its theme variables on the workbench element, and our UI lives
// outside it. Copy the few we use onto our elements, and again whenever the theme changes.
const THEME_VARS = [
	'--vscode-sideBar-background', '--vscode-editor-background', '--vscode-foreground',
	'--vscode-descriptionForeground', '--vscode-focusBorder', '--vscode-panel-border',
	'--vscode-panel-background', '--vscode-sideBarSectionHeader-background',
	'--vscode-button-background', '--vscode-button-foreground',
	'--vscode-button-secondaryBackground', '--vscode-button-secondaryForeground',
	'--vscode-input-background', '--vscode-input-foreground',
	'--vscode-list-activeSelectionBackground', '--vscode-list-activeSelectionForeground', '--vscode-list-hoverBackground',
	'--vscode-titleBar-activeBackground', '--vscode-titleBar-activeForeground',
	'--vscode-inputValidation-warningBackground', '--vscode-inputValidation-warningForeground',
	'--vscode-inputValidation-errorBackground', '--vscode-inputValidation-errorForeground',
	'--vscode-widget-shadow',
	'--vscode-font-family', '--vscode-editor-font-family',
];

function syncTheme(workbench) {
	const copy = () => {
		const computed = getComputedStyle(workbench);
		const style = document.documentElement.style;
		for (const name of THEME_VARS) {
			const value = computed.getPropertyValue(name);
			if (value) style.setProperty(name, value);
		}
		const bg = computed.getPropertyValue('--vscode-editor-background');
		if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg.trim());
	};
	new MutationObserver(copy).observe(workbench, { attributes: true, attributeFilter: ['class'] });
	copy();
	setTimeout(copy, 2000);
}

// The trust screen opens as an editor, which a drawer (the maximized AI side bar) would
// cover. Restricted Mode means no companion, so the drawers are closed with VS Code's own
// keys first. Without the banner's link, the command palette finds the same command.
function openTrust() {
	const workbench = document.querySelector(state.selectors.workbench);
	if (state.view !== 'editor') {
		state.view = 'editor';
		render();
	}
	for (const part of visibleParts().filter((p) => CLOSE_PART_KEYS[p])) sendKey({ ...CLOSE_PART_KEYS[part], target: workbench });
	setTimeout(() => {
		const banner = document.querySelector(state.selectors.banner);
		const manage = banner && [...banner.querySelectorAll('a')].find((a) => /Manage/i.test(a.textContent));
		if (manage) return manage.click();
		sendKey({ key: 'F1', keyCode: 112, code: 'F1', target: workbench });
		setTimeout(() => {
			const input = document.querySelector(state.selectors.quickInputBox);
			if (!input) return;
			input.value = 'Manage Workspace Trust';
			input.dispatchEvent(new Event('input', { bubbles: true }));
		}, 500);
	}, 400);
}

// Restricted Mode disables the companion extension: bridge, views and file opening stop.
function watchTrust() {
	const notice = document.getElementById('hd-trust');
	let dismissed = false;
	let wasRestricted = false;
	const update = () => {
		const banner = document.querySelector(state.selectors.banner);
		const restricted = !!banner && banner.getBoundingClientRect().height > 0 && /Restricted Mode/i.test(banner.textContent);
		if (!restricted) dismissed = false;
		if (restricted === wasRestricted) return;
		wasRestricted = restricted;
		notice.hidden = !restricted || dismissed;
		if (restricted && !dismissed) {
			recordNotification(t('trust.notice'));
			notice.replaceChildren(
				el('span', { 'data-i18n': 'trust.notice' }, t('trust.notice')),
				button({ 'data-i18n': 'trust.manage' }, t('trust.manage'), openTrust),
				button({ 'aria-label': t('aria.close'), 'data-i18n-aria': 'aria.close' }, icon('close'), () => { dismissed = true; notice.hidden = true; relayout(); }),
			);
		}
		requestAnimationFrame(relayout);
	};
	let queued = false;
	new MutationObserver((records) => {
		if (queued || records.every((r) => r.target.closest?.('#hd-viewbar, #hd-fab'))) return;
		queued = true;
		requestAnimationFrame(() => {
			queued = false;
			update();
			syncViewFromLayout();
			placeViewbar();
		});
	}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
	update();
}

// ---------------------------------------------------------------- boot

async function loadJson(name) {
	const res = await fetch(BASE + name, { cache: 'no-cache' });
	return res.json();
}

function waitFor(selector) {
	return new Promise((resolve) => {
		const found = document.querySelector(selector);
		if (found) return resolve(found);
		const obs = new MutationObserver(() => {
			const e = document.querySelector(selector);
			if (e) {
				obs.disconnect();
				resolve(e);
			}
		});
		obs.observe(document.documentElement, { childList: true, subtree: true });
	});
}

// ---------------------------------------------------------------- localhost links
//
// "http://localhost:3300" in a chat answer or the terminal means the PC, but on the phone
// it would open the phone itself. Such links go through the proxy instead
// (proxy/ports.mjs), unless this browser runs on the PC. VS Code opens links with
// window.open(url), or on Safari window.open() and then newTab.location.href = url.
//
// On the phone a localhost link opens in the code view first (a preview over the editor,
// same origin, so the app works as usual); "Open in browser" takes it full screen in a
// tab. Other links open in a tab. Safari blocks a tab that no tap opened, and links from
// the AI chat reach the page only after a round trip to the PC (the agent hands them to
// $BROWSER); such a link is offered as a banner to tap instead of being lost.
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/;
const PORT_BASE = `${BASE}port/`;

function localUrl(href) {
	if (LOOPBACK.test(location.hostname)) return href;
	let url;
	try {
		url = new URL(String(href), location.href);
	} catch {
		return href;
	}
	if (!/^https?:$/.test(url.protocol) || !LOOPBACK.test(url.hostname)) return href;
	const port = url.port || (url.protocol === 'https:' ? '443' : '80');
	return `${location.origin}${PORT_BASE}${port}${url.pathname}${url.search}${url.hash}`;
}

const isForwarded = (href) => String(href).startsWith(`${location.origin}${PORT_BASE}`);
const shownUrl = (href) => String(href).replace(`${location.origin}${PORT_BASE}`, 'localhost:');
const mobileUi = () => document.documentElement.classList.contains('hd-mobile');
const tapped = () => !navigator.userActivation || navigator.userActivation.isActive;

function offerLink(href) {
	document.getElementById('hd-link')?.remove();
	const close = () => box.remove();
	// A plain link (not onTap, which cancels the click): the tap itself opens the tab.
	const link = el('a', { href, target: '_blank', rel: 'noopener' }, el('b', {}, t('link.open')), el('small', {}, shownUrl(href)));
	link.addEventListener('click', () => setTimeout(close));
	const box = el('div', { id: 'hd-link', role: 'status' }, link, el('button', { type: 'button', 'aria-label': 'Close', onclick: close }, icon('close')));
	recordNotification(t('link.open'), shownUrl(href));
	document.body.append(box);
	setTimeout(close, 20000);
}

const preview = { port: null };

/** What the preview shows now, as a link that opens the same page in a tab. */
function previewHref() {
	const frame = document.querySelector('#hd-preview iframe');
	if (!preview.port) {
		try {
			return frame.contentWindow.location.href; // handremote's page: same origin, its own path
		} catch {
			return frame.src;
		}
	}
	let path = '/';
	try {
		const loc = frame.contentWindow.location;
		path = (loc.pathname.startsWith(PORT_BASE) ? loc.pathname.replace(/^\/__handide\/port\/\d+/, '') || '/' : loc.pathname) + loc.search + loc.hash;
	} catch {}
	return `${location.origin}${PORT_BASE}${preview.port}${path}`;
}

function setPreviewBar(href) {
	const box = document.getElementById('hd-preview');
	const screen = href.startsWith(`${location.origin}${SCREEN_BASE}`) || (!!screenOrigin() && href.startsWith(`${screenOrigin()}/`));
	box.querySelector('.hd-preview-url').textContent = screen ? t('pc.preview') : shownUrl(href); // not its token
	box.querySelector('.hd-preview-open').href = href;
}

function showPreview(href) {
	preview.port = href.slice(`${location.origin}${PORT_BASE}`.length).match(/^\d+/)?.[0];
	let box = document.getElementById('hd-preview');
	if (!box) {
		const frame = el('iframe', { title: 'Preview' });
		frame.addEventListener('load', () => frame.src !== 'about:blank' && setPreviewBar(previewHref()));
		// A plain link: the tap opens the tab, so Safari lets it through.
		const open = el('a', { class: 'hd-preview-open', target: '_blank', rel: 'noopener' }, icon('link-external'), el('span', { 'data-i18n': 'preview.browser' }, t('preview.browser')));
		const bar = el(
			'div',
			{ class: 'hd-preview-bar' },
			el('button', { type: 'button', 'aria-label': 'Close', onclick: closePreview }, icon('close')),
			el('span', { class: 'hd-preview-url' }),
			el('button', { type: 'button', 'aria-label': 'Reload', onclick: () => frame.contentWindow?.location.reload() }, icon('refresh')),
			open,
		);
		box = el('div', { id: 'hd-preview', hidden: true }, bar, frame);
		document.body.append(box);
	}
	box.querySelector('iframe').src = href;
	setPreviewBar(href);
	state.previewOpen = true;
	if (state.view === 'editor') render();
	else showView('editor');
	requestAnimationFrame(placeFab); // below the page's own top bar
}

// ---------------------------------------------------------------- handremote
//
// handremote (a separate project) shows the PC's windows, widgets and tray at the phone's
// size. When it runs on this PC, handide relays it (proxy/screen-link.mjs) and the current
// PC's chip in the menu gets a small icon that opens it in the preview, through handide's
// own address and token.
const SCREEN_BASE = `${BASE}screen/`;
const screenState = { available: false, compatible: false };

async function loadScreenStatus() {
	try {
		const res = await fetch(`${BASE}screen-status`, { cache: 'no-store' });
		Object.assign(screenState, await res.json());
	} catch {
		return;
	}
	renderDevices(); // the PC list may have been drawn before this answer: its remote icon follows it
}

function openScreen() {
	if (!screenState.available) return showRemoteGuide();
	if (!screenState.compatible) return toast(t('pc.update'));
	let ask = true;
	try {
		ask = localStorage.getItem('handide.screenNotice') !== '0';
	} catch {}
	if (ask) return showScreenNotice();
	showScreen();
}

// handremote is its own app, opened in the preview at its own address (and token) when that
// is on this same host (another port: the same site, so Safari keeps its sign-in there).
// Otherwise (handide opened by a LAN address, or no Tailscale on handremote's side) it
// opens through handide's relay, also in the preview.
function screenUrl() {
	try {
		const url = new URL(screenState.url);
		if (url.hostname !== location.hostname) return null;
		url.searchParams.set('handide', location.origin); // where its web apps go (below)
		return url.href;
	} catch {
		return null;
	}
}
function showScreen() {
	showPreview(screenUrl() || `${location.origin}${SCREEN_BASE}`);
}
// This page may frame handremote's own address only if handremote ran when the page loaded
// (server.mjs adds it to the page's frame-src). Started later: it opens through the relay.
document.addEventListener('securitypolicyviolation', (e) => {
	const origin = screenOrigin();
	if (!origin || !String(e.blockedURI).startsWith(origin) || !/frame-src|child-src/.test(e.effectiveDirective)) return;
	showPreview(`${location.origin}${SCREEN_BASE}`);
});

/** A small card over the page; a tap outside it closes it. */
function showNotice(...children) {
	document.getElementById('hd-notice')?.remove();
	const close = el('button', { type: 'button', class: 'hd-notice-close hd-icon-btn', 'aria-label': t('aria.close'), 'data-i18n-aria': 'aria.close', onclick: () => box.remove() }, icon('close'));
	const card = el('div', { class: 'hd-notice-card' }, close, ...children);
	const box = el('div', { id: 'hd-notice', role: 'dialog', 'aria-modal': 'true' }, card);
	recordNotification(children.filter((c) => c?.matches?.('strong, p')).map((c) => c.textContent).join('\n'));
	box.addEventListener('pointerdown', (e) => e.target === box && box.remove());
	document.body.append(box);
	return () => box.remove();
}

// Shown before the PC's screen opens, until "Show this next time" is unticked there.
function showScreenNotice() {
	const again = el('input', { type: 'checkbox', checked: true });
	const open = () => {
		try {
			localStorage.setItem('handide.screenNotice', again.checked ? '1' : '0');
		} catch {}
		close();
		showScreen();
	};
	const close = showNotice(
		el('strong', {}, icon('remote'), ' ', t('pc.noticeTitle')),
		el('p', {}, t('pc.notice')),
		el('label', { class: 'hd-notice-again' }, again, el('span', {}, t('pc.noticeAgain'))),
		el(
			'div',
			{ class: 'hd-sheet-actions' },
			el('button', { type: 'button', onclick: () => close() }, t('action.cancel')),
			el('button', { type: 'button', class: 'hd-notice-open', onclick: open }, t('pc.noticeOpen')),
		),
	);
}

// handremote is not running on this PC: what it is and how to start it, or turn the icon off.
const HANDREMOTE_INSTALL = 'npm install -g github:YangJongWon/handremote\nhandremote';
function showRemoteGuide() {
	const close = showNotice(
		el('strong', {}, icon('remote'), ' ', t('pc.guideTitle')),
		el('p', {}, t('pc.guide')),
		el('pre', { class: 'hd-notice-code' }, HANDREMOTE_INSTALL),
		el('p', {}, t('pc.guideAfter')),
		el(
			'div',
			{ class: 'hd-sheet-actions' },
			el(
				'button',
				{
					type: 'button',
					class: 'hd-notice-never',
					onclick: () => {
						close();
						setRemoteIcon(false);
						toast(t('pc.hidden'));
					},
				},
				t('pc.never'),
			),
			el('button', { type: 'button', onclick: () => copyText(HANDREMOTE_INSTALL, t('pc.copied')) }, t('pc.copy')),
			el('button', { type: 'button', class: 'hd-notice-open', onclick: () => close() }, t('action.ok')),
		),
	);
}

// handremote's "web apps" open in this same preview, through handide's own forwarder: from
// its page in the preview (same origin) or from its own tab at its own address.
const screenOrigin = () => {
	try {
		return new URL(screenState.url).origin;
	} catch {
		return null;
	}
};
window.addEventListener('message', (e) => {
	if ((e.origin !== location.origin && e.origin !== screenOrigin()) || e.data?.handremote !== 'openPort') return;
	const port = Number(e.data.port);
	if (Number.isInteger(port) && port > 0 && port < 65536) showPreview(`${location.origin}${PORT_BASE}${port}/`);
});

// A pointer-transparent overlay leaves native editor drag handling available.
function installLinkDropPreview() {
	const portrait = () => matchMedia('(orientation: portrait)').matches;
	const configure = (drag = false) => bridgeCall('handide.linkLayout', { portrait: portrait(), drag });
	let box, expiry, reported = 0, dropped = false;
	const clear = () => { clearTimeout(expiry); if (box) box.hidden = true; };
	const linkDrag = (e) => [...(e.dataTransfer?.types || [])].some((type) =>
		['text/uri-list', 'text/plain', 'application/vnd.code.uri-list'].includes(type));
	const destination = (e) => portrait()
		? (e.clientY < innerHeight / 2 ? 'top' : 'bottom')
		: (e.clientX < innerWidth / 2 ? 'left' : 'right');
	configure();
	document.addEventListener('dragstart', () => { dropped = false; }, true);
	window.addEventListener('orientationchange', () => { clear(); configure(); });
	document.addEventListener('dragover', (e) => {
		if (!linkDrag(e)) return clear();
		e.preventDefault();
		if (!box) {
			box = el('div', { id: 'hd-link-drop-preview', 'aria-hidden': 'true' });
			document.body.append(box);
		}
		box.dataset.side = destination(e);
		box.hidden = false;
		clearTimeout(expiry);
		expiry = setTimeout(clear, 900);
		if (Date.now() - reported > 500) { reported = Date.now(); configure(true); }
	}, true);
	document.addEventListener('drop', async (e) => {
		const side = destination(e);
		clear();
		if (!linkDrag(e)) return;
		dropped = true;
		const raw = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
		const href = raw.split(/\r?\n/).find((line) => line.trim() && !line.startsWith('#'))?.trim();
		if (href && /^(file|vscode-remote):/i.test(href)) {
			e.preventDefault();
			e.stopImmediatePropagation();
			const result = await bridgeCall('handide.dropLink', { href, portrait: portrait(), side });
			if (result?.ok) { state.previewOpen = false; showView('editor'); }
		} else configure(true);
	}, true);
	document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) clear(); }, true);
	document.addEventListener('dragend', () => { clear(); if (!dropped) configure(); dropped = false; }, true);
	window.addEventListener('blur', clear);
	document.addEventListener('visibilitychange', () => document.hidden && clear());
	// Locally hosted extension webviews are nested documents. DOM drag events do not
	// bubble out of iframes, so relay accessible frames into the same drop handler.
	const watched = new WeakSet();
	const watchFrames = (doc, frame) => {
		if (watched.has(doc)) return;
		watched.add(doc);
		if (frame) doc.addEventListener('click', (event) => {
			if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
			const href = fileLinkFromEvent(event, state.selectors.fileLinks);
			if (!parseFileLink(href)) return;
			let host = frame;
			while (host.ownerDocument.defaultView.frameElement) host = host.ownerDocument.defaultView.frameElement;
			event.preventDefault();
			event.stopImmediatePropagation();
			openWebviewFileLink({ origin: location.origin, source: host.contentWindow, data: { handide: 'open-file-link', href } });
		}, true);
		if (frame) for (const type of ['dragstart', 'dragover', 'drop', 'dragend', 'dragleave']) {
			doc.addEventListener(type, (e) => {
				let x = e.clientX, y = e.clientY, current = frame;
				while (current) {
					const rect = current.getBoundingClientRect();
					x += rect.left; y += rect.top;
					current = current.ownerDocument.defaultView.frameElement;
				}
				const relay = new DragEvent(type, { cancelable: true, clientX: x, clientY: y, dataTransfer: e.dataTransfer });
				document.dispatchEvent(relay);
				if (relay.defaultPrevented) {
					e.preventDefault();
					if (type === 'drop') e.stopImmediatePropagation();
				}
			}, true);
		}
		const watchFrame = (child) => {
			try { if (child.contentDocument) watchFrames(child.contentDocument, child); } catch {}
		};
		const scan = (node) => {
			if (node.nodeType !== 1 && node.nodeType !== 9) return;
			if (node.localName === 'iframe') watchFrame(node);
			for (const child of node.querySelectorAll('iframe')) watchFrame(child);
		};
		// Navigations replace the document of an existing iframe; only that frame
		// needs reattaching. Text/chat updates inspect their added subtrees only.
		doc.addEventListener('load', (event) => { if (event.target.localName === 'iframe') watchFrame(event.target); }, true);
		new MutationObserver((records) => {
			for (const record of records) for (const node of record.addedNodes) scan(node);
		}).observe(doc, { childList: true, subtree: true });
		scan(doc);
	};
	watchFrames(document);
}

function closePreview() {
	const box = document.getElementById('hd-preview');
	if (!box || !state.previewOpen) return;
	state.previewOpen = false;
	box.querySelector('iframe').src = 'about:blank';
	render();
	placeFab();
}

/** Opens a link as described above; `openTab` opens a real tab (only while tapped). */
function openLink(href, openTab) {
	const local = localUrl(href);
	if (isForwarded(local) && mobileUi()) return showPreview(local);
	if (tapped()) return openTab(local);
	offerLink(local);
}

/** Stands in for the tab VS Code opens first on Safari; the address it then sets goes to openLink. */
function deferredTab(openTab) {
	const go = (v) => openLink(v, openTab);
	const tab = {
		closed: false,
		opener: null,
		focus() {},
		close() { tab.closed = true; },
		document: { documentElement: { style: {} }, body: { style: {} } },
		get location() {
			return { set href(v) { go(v); }, assign: go, replace: go };
		},
		set location(v) { go(v); },
	};
	return tab;
}

async function openWebviewFileLink(event) {
	if (!mobileUi() || event.origin !== location.origin || event.data?.handide !== 'open-file-link') return;
	// Only a webview host embedded by this workbench may ask it to open a file.
	if (![...document.querySelectorAll('iframe')].some((frame) => frame.contentWindow === event.source)) return;
	const target = parseFileLink(event.data.href);
	if (!target || (!target.absolute && !state.folder?.path)) return;
	const path = target.absolute ? target.path : `${state.folder.path.replace(/[\\/]$/, '')}/${target.path}`;
	const options = { preview: false, viewColumn: 1 };
	if (target.line) {
		const at = { line: Math.max(0, target.line - 1), character: Math.max(0, target.column - 1) };
		options.selection = { start: at, end: at };
	}
	try {
		const response = await api(`${BASE}bridge/call`, { method: 'POST', body: { command: 'vscode.open', args: [{ $file: path }, options] } });
		if (!response.ok) throw new Error(response.error || 'Could not open file');
		state.previewOpen = false;
		showView('editor');
	} catch (error) { toast(error.message); }
}

function installLocalLinks() {
	window.addEventListener('message', openWebviewFileLink);
	const open = window.open;
	window.open = function (url, ...rest) {
		const openTab = (u) => open.call(window, u, ...rest);
		if (!url) return deferredTab((u) => open.call(window, u, '_blank', 'noopener'));
		let win = null;
		openLink(url, (u) => (win = openTab(u)));
		return win;
	};
	// Plain <a href> links that VS Code leaves to the browser.
	document.addEventListener(
		'click',
		(e) => {
			const a = e.target.closest?.('a[href]');
			if (!a || a.closest('#hd-link, #hd-preview')) return;
			const local = localUrl(a.href);
			if (local === a.href) return;
			if (mobileUi()) {
				e.preventDefault();
				showPreview(local);
			} else a.href = local;
		},
		true,
	);
}

// The DOM hooks the layer cannot lay out the screen without. VS Code creates all of them
// as the workbench starts, so one still missing a while later means this build changed
// them: plain VS Code is better than a layout that hides parts of it.
const ESSENTIAL_HOOKS = (s) => [s.workbench, s.parts.editor, s.parts.panel, s.parts.sidebar];

/** Turns the layer off on this page and says why, on the phone and in the PC's log. */
async function standDown(reason) {
	if (document.getElementById('hd-standdown')) return;
	document.documentElement.classList.remove('hd-mobile', 'hd-menu-open', 'hd-drawer-open');
	// Everything the layer added stays in the DOM (timers still find it) but is not shown.
	const style = document.createElement('style');
	style.textContent = 'body > [id^="hd-"]:not(#hd-standdown) { display: none !important; }';
	document.head.append(style);
	const info = await api(`${BASE}editor`).catch(() => null);
	const build = info?.served?.version ?? info?.served?.commit?.slice(0, 10) ?? '?';
	recordNotification(t('standdown.notice', build));
	const box = el('div', { id: 'hd-standdown', role: 'alert' }, el('span', {}, t('standdown.notice', build)), el('button', { type: 'button', 'aria-label': 'Close', onclick: () => box.remove() }, '×'));
	box.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:100000;display:flex;gap:8px;align-items:flex-start;padding:10px 12px;border-radius:8px;background:#5c2b00;color:#fff;font:14px/1.4 system-ui,sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.4)';
	box.lastElementChild.style.cssText = 'flex:none;background:none;border:0;color:inherit;font-size:20px;line-height:1';
	document.body.append(box);
	api(`${BASE}editor/report`, { method: 'POST', body: { reason: `${reason} (VS Code ${build})` } }).catch(() => {});
}

async function checkHooks(selectors) {
	await new Promise((r) => setTimeout(r, 10_000));
	const missing = ESSENTIAL_HOOKS(selectors).filter((s) => s && !document.querySelector(s));
	if (missing.length) standDown(`missing ${missing.join(', ')}`);
}

async function main() {
	installLocalLinks(); // desktop browsers on another machine need it too
	const [config, commands, selectors] = await Promise.all([loadJson('config.json'), loadJson('commands.json'), loadJson('selectors.json')]);
	config.menu ??= DEFAULT_MENU;
	config.accessoryKeys ??= ['esc', 'tab', 'ctrl', 'left', 'up', 'down', 'right', 'undo', 'input'];
	Object.assign(state, { config, commands, selectors });

	const mobile = window.matchMedia(`(max-width: ${config.breakpoint}px), (pointer: coarse)`);
	if (!mobile.matches) return; // desktop browsers get plain VS Code

	document.documentElement.classList.add('hd-mobile');
	document.documentElement.lang = lang;
	state.folder = pageFolder();
	state.view = savedView();
	installViewportShim();
	build();
	startStartupScreen();
	loadPushHistory();
	render();
	installGestures();
	installReturnFocus();
	watchNetwork();
	setTimeout(watchAwayWork, 4000);
	document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && watchAwayWork());

	updateKeys();
	vv?.addEventListener('resize', updateKeys);
	vv?.addEventListener('scroll', relayout);
	window.addEventListener('orientationchange', () => setTimeout(updateKeys, 300));
	document.addEventListener('focusin', onFocusIn);
	document.addEventListener('focusout', onFocusOut);
	document.addEventListener('beforeinput', onBeforeInput, true);
	document.addEventListener(
		'keydown',
		(e) => {
			if (e.key !== 'Escape') return;
			if (document.querySelector('#hd-notice[role="dialog"]')) document.getElementById('hd-notice').remove();
			else if (!document.getElementById('hd-notification-history').hidden) closeNotificationHistory();
			else if (gallery.viewing) closeGalleryView();
			else if (!document.getElementById('hd-gallery').hidden) closeGallery();
			else if (state.menuOpen) closeMenu();
			else if (state.drawerOpen) closeDrawer();
			else for (const id of [...alertTimers.keys()]) dismissAlert(id);
		},
		true,
	);

	// waitFor never settles when the workbench selector itself changed.
	setTimeout(() => document.querySelector(selectors.workbench) || standDown(`missing ${selectors.workbench}`), 60_000);
	const bridgeReady = builtin() ? Promise.resolve(false) : waitForBridge();
	syncTheme(await waitFor(selectors.workbench));
	checkHooks(selectors);
	watchTrust();
	watchTitle();
	state.folder = pageFolder();
	renderMenuHead();
	loadDevices();
	if (state.folder) loadDir(state.folder.path, true).then(renderDrawer);
	if (await bridgeReady) {
		await startCompanionUi();
	} else {
		setTimeout(restoreView, 2500);
	}
}

main().catch((err) => {
	console.error('[handide] layer failed', err);
	if (mobileUi()) standDown(`layer error: ${err.message}`);
});
