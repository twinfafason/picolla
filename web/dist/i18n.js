/* PICOLLA — one page, two languages.
   Korean is the source language: the markup, the editor and the gallery write
   Korean, and this file carries the English rendering for every visible string
   plus a thin DOM layer that swaps text in place. A choice the visitor makes is
   kept in localStorage (picolla_lang); without one, the browser's own language
   decides. document.documentElement.lang and document.title follow the choice,
   and listeners registered through onChange() redraw anything that is not DOM —
   most importantly the collage canvas. */
(() => {
  const STORE = 'picolla_lang'

  const count = value => Number(String(value ?? 0).replace(/[^\d]/g, '')) || 0
  const photos = vars => `${vars.n} ${count(vars.n) === 1 ? 'photo' : 'photos'}`

  /* ── English copy ──────────────────────────────────────────────────────
     Keys are the exact Korean strings the app renders. Entries are strings
     with {placeholders}, or functions when English needs a plural. */
  const EN = {
    /* document */
    'PICOLLA — 사진 콜라주 만들기 | 사진을 모아 한 장으로': 'PICOLLA — Photo Collage Maker | Gather Your Photos into One Print',
    '사진 콜라주 만들기, PICOLLA. 휴대폰 사진이나 폴더에서 골라 서른 가지 구도로 한 장에 담는 포토 콜라주 웹앱. 설치 없이 브라우저에서 바로 사용하세요.':
      'PICOLLA is a photo collage maker. Choose photos from your phone or a folder and combine them into one print in thirty layouts, right in your browser with no install.',

    /* header, navigation, hero */
    'PICOLLA 홈으로': 'PICOLLA home',
    '새로 시작': 'New',
    '사진 열기': 'Open photos',
    '작업 메뉴': 'Workspace menu',
    '둘러보기 메뉴 열기': 'Open the section menu',
    '콜라주 예시': 'Examples',
    '30가지 구도': '30 layouts',
    '자랑 갤러리': 'Gallery',
    '자주 묻는 질문': 'FAQ',
    '언어': 'Language',
    '한국어': 'Korean',
    'PICOLLA 첫 화면': 'PICOLLA home',
    '사진 콜라주 스튜디오': 'Photo Collage Studio',
    '사진을 모아,': 'Gather your photos,',
    '한 장으로.': 'into one print.',
    '수백 장의 순간이 한 장의 화보가 됩니다.': 'Hundreds of moments become a single spread.',
    '30가지 구도, 사진은 이 기기 안에서만.': '30 layouts — and your photos stay on this device.',
    '사진이 어디로 가는지, 한 작품에 몇 장까지 담기는지, 저장은 어떻게 하는지 먼저 확인해 보세요. 더 궁금한 점은 아래 ‘만든 사람에게’에서 적어 주시면 답해 드립니다.':
      'Find out where your photos go, how many fit in one piece, and how saving works. For anything else, write to the maker below.',
    '예시로 먼저 해보기': 'Try with a sample first',
    '작업으로 돌아가기': 'Back to the editor',
    '작품 둘러보기': 'Browse the gallery',
    '원본 사진은 기기에서만 처리합니다': 'Your original photos are processed only on this device',
    '한 작품 500장까지': 'Up to 500 photos per piece',
    '아래로 살펴보기': 'Scroll to explore',
    '이탈리아 여행 사진 여섯 장을 폴라로이드처럼 늘어놓은 모습':
      'Six Italian travel photos laid out like Polaroids',
    '아말피 해안의 배': 'A boat off the Amalfi coast',
    '로마의 고대 신전': 'An ancient temple in Rome',
    '포지타노 해안 마을': 'The coastal town of Positano',
    '이탈리아의 오래된 골목': 'An old alley in Italy',
    '이탈리아 시장': 'An Italian market',
    '포지타노 해안 테라스': 'A terrace above Positano',

    /* what you can make */
    '이런 걸 만듭니다': 'What you can make',
    '사진을 담는 방법은': 'Every story gathers',
    '저마다 다르니까요.': 'its own way.',
    '모양 · 십자가': 'Shape · Cross',
    '운동회': 'Field day',
    '운동회의 하루가, 십자가 한 장이 됩니다.': 'A whole field day becomes a single cross.',
    '이 구도로 시작': 'Start with this layout',
    '행 맞춤 · 169장': 'Rows · 169 photos',
    '주일': 'Sundays',
    '한 해의 주일이 한 장에 쌓입니다.': 'A year of Sundays stacks into one print.',
    '큰 사진 · 89장': 'Hero · 89 photos',
    '송구영신': 'New Year’s Eve',
    '한 해의 마지막 밤이 한 장으로 남습니다.': 'The last night of the year, kept in one frame.',
    '행 맞춤 · 500장': 'Rows · 500 photos',
    '한 해의 기록': 'The year, kept',
    '사진 500장이, 한 장의 벽이 됩니다.': 'Five hundred photos become one wall.',
    '전시 포스터 · 20장': 'Exhibition poster · 20 photos',
    '이탈리아 여행': 'Italy',
    '돌아온 뒤에, 여행기를 한 장으로.': 'Home again, the journey in one print.',
    '체육관 운동회 사진을 십자가 모양으로 채운 콜라주':
      'A field-day collage filled into the shape of a cross',
    '한 해의 주일 예배 사진 169장을 줄마다 반듯하게 맞춰 이어 붙인 콜라주':
      'A year of Sunday services, 169 photos aligned row by row',
    '송구영신 예배의 큰 사진 한 장 옆에 그날의 사진 89장을 나란히 담은 콜라주':
      'A New Year’s Eve service: one large photo beside 89 from the night',
    '한 해 동안 찍은 사진 500장을 줄마다 반듯하게 맞춰 채운 콜라주':
      'Five hundred photos from one year, aligned row by row',
    '이탈리아 여행 사진 스무 장을 여백 있는 액자에 담은 전시 포스터':
      'Twenty Italian travel photos in a matted exhibition poster',

    /* thirty layouts */
    '구도 서른 가지': 'Thirty layouts',
    '사진 수와 분위기에 맞춰 고르세요.': 'Choose by the number of photos and the mood you want.',
    '큰 사진': 'Hero',
    '잡지': 'Magazine',
    '전시 포스터': 'Exhibition poster',
    '신문 1면': 'Front page',
    '3폭 트립틱': 'Triptych',
    '양면 화보': 'Spread',
    '아치 갤러리': 'Arched gallery',
    '모던 2분할': 'Modern diptych',
    '사진 더미': 'Photo stack',
    '35mm 필름 시트': '35mm contact sheet',
    '폴라로이드': 'Polaroid',
    '폴라로이드 산개': 'Scattered Polaroids',
    '영화 필름 띠': 'Film strip',
    '부채꼴 카드 덱': 'Fan deck',
    '영화 필름': 'Film strip',
    '우표 시트': 'Stamp sheet',
    '부채꼴 카드': 'Fan deck',
    '모양': 'Shape',
    '하트': 'Heart',
    '원': 'Circle',
    '십자가': 'Cross',
    '글자': 'Letters',
    '대각선 띠': 'Diagonal bands',
    '황금비율': 'Golden ratio',
    '육각 벌집': 'Honeycomb',
    '마름모 격자': 'Diamond lattice',
    '한반도': 'Korea Map',
    '그리드': 'Grid',
    '행 맞춤': 'Rows',
    '열 맞춤': 'Columns',
    '가운데 강조': 'Center focus',
    '갤러리 월': 'Gallery wall',
    '타임라인': 'Timeline',
    '갤러리 프레임': 'Gallery frame',
    '골드 라인 프레임': 'Gold line frame',
    '월넛 프레임': 'Walnut frame',
    '오크 프레임': 'Oak frame',
    '{name} 구도 예시': vars => `${vars.name} layout example`,
    '구도 서른 가지 (목록)': 'Thirty layouts',

    /* gallery */
    '당신의 추억도, 여기에.': 'Your moments belong here too.',
    '가족의 하루, 함께한 모임, 오래 기억하고 싶은 여행.':
      'A day with family, a gathering of friends, a trip worth keeping.',
    '정성껏 모은 한 장이 누군가에게는 좋은 영감이 됩니다.':
      'A print made with care can inspire someone else.',
    '완성작만 직접 선택해요': 'You choose only the finished piece',
    '작업에 쓴 원본 사진이나 폴더 전체는 올라가지 않습니다.':
      'The source photos and folders never leave your device.',
    '공개 동의 후에만 보내요': 'Sent only with your consent',
    '선택한 이미지와 제목, 닉네임, 설명이 전달됩니다.':
      'Only the image you pick, its title, name and note are sent.',
    '확인한 뒤 함께 감상해요': 'Reviewed, then shared',
    '보내주신 작품은 운영자가 확인한 후 갤러리에 공개합니다.':
      'Submissions appear in the gallery once the curator has seen them.',
    '아직 첫 작품을 기다리고 있어요. 멋진 결과도, 소박한 기록도 환영합니다.':
      'Waiting for the first piece. Grand results and quiet records both welcome.',
    '작품을 불러오는 중입니다…': 'Loading pieces…',
    '갤러리를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.':
      'Could not load the gallery. Please try again in a moment.',
    '다시 불러오기': 'Try again',
    '이 사진을 읽지 못했습니다.': 'Could not read this photo.',
    '사진을 준비하지 못했습니다.': 'Could not prepare the photo.',
    '저장한 완성작을 먼저 골라 주세요.': 'Choose a finished piece first.',
    '완성작을 준비하고 있어요…': 'Preparing your piece…',
    '완성작을 보내는 중입니다…': 'Sending your piece…',
    '완성작을 받았습니다. 운영자가 확인한 뒤 갤러리에 공개합니다.':
      'Received. The curator will review it before it appears in the gallery.',
    '올리지 못했습니다. 잠시 뒤 다시 해보세요.': 'Could not upload. Please try again in a moment.',
    '내 완성작 소개하기': 'Share your piece',
    '{title} — {maker}님이 만든 콜라주': vars => `${vars.title} — a collage by ${vars.maker}`,

    /* notes and applause */
    '후기와 응원': 'Notes & cheers',
    '수백 장을 한 장으로 남기는 즐거움, 어떠셨나요? 써 보신 느낌이나 바라는 점을 가볍게 남겨 주세요.':
      'How was it to gather hundreds of photos into one print? Leave a thought or a wish.',
    '박수 보내기': 'Send applause',
    '박수 보냈습니다': 'Applause sent',
    '잠시 뒤 다시': 'Try again shortly',
    '이름': 'Name',
    '한마디': 'A note',
    '남기기': 'Post',
    '남기는 중': 'Posting…',
    '남겼습니다. 확인 후 표시됩니다.': 'Posted. It appears after a quick review.',
    '남기지 못했습니다.': 'Could not post.',
    '남기지 못했습니다. 잠시 뒤 다시 해보세요.': 'Could not post. Please try again in a moment.',
    '지나가는 사람': 'Someone passing by',

    /* closing, FAQ, footer */
    '지금, 사진을 골라볼까요?': 'Shall we choose your photos?',
    '사진 몇 장을 고르거나, 폴더째 가져올 수 있어요.':
      'Pick a handful of photos, or bring in a whole folder.',
    '사진 고르기': 'Choose photos',
    '폴더에서 가져오기': 'Import from a folder',
    '시작하기 전에': 'Before you begin',
    '불러온 사진이 외부로 유출되거나 서버에 저장되나요?':
      'Are my photos uploaded or stored on a server?',
    '콜라주를 만드는 원본 사진은 지금 쓰는 기기 안에서 처리하고, 서버로 보내지 않습니다. 갤러리에 직접 보내기로 선택한 완성 이미지와 작성한 소개만 전송됩니다. 완성한 이미지는 편집 화면의 "이미지 저장"으로 바로 기기에 내려받아 두세요.':
      'The original photos are processed inside this device and never sent to a server. Only a finished image you choose to submit to the gallery, with the note you write, is transmitted. Save your finished image to the device with “Save image” in the editor.',
    '완성한 콜라주는 어떻게 저장하나요?': 'How do I save the finished collage?',
    '편집 화면의 "이미지 저장"을 누르면 PNG 또는 JPEG 파일로 내려받을 수 있습니다. 휴대폰에서는 저장 안내창의 내려받기 또는 공유 기능을 이용하세요. 기기에 따라 다운로드 폴더에 저장될 수 있습니다.':
      'Press “Save image” in the editor to download a PNG or JPEG. On a phone, use the download or share option in the save sheet. Depending on the device it may go to the Downloads folder.',
    '사진은 몇 장까지 넣을 수 있나요?': 'How many photos can one piece hold?',
    '한 작품에 최대 500장까지 담을 수 있습니다. 선택한 사진을 빠짐없이 배치하며, 비슷하거나 선명도가 낮은 사진은 확인 후 직접 제외할 수 있습니다. 준비 시간은 사진 크기와 기기에 따라 달라집니다.':
      'Up to 500 photos in one piece. Every selected photo is placed, and similar or soft photos can be reviewed and removed by hand. Preparation time depends on photo size and the device.',
    '휴대폰에서도 쓸 수 있나요?': 'Does it work on a phone?',
    '네. "사진 열기"에서 휴대폰의 사진을 고르거나 파일·폴더를 가져올 수 있습니다. iCloud 등 클라우드에만 있는 사진은 기기로 내려받는 시간이 먼저 필요할 수 있습니다. 홈화면에 추가해 사용할 수도 있습니다.':
      'Yes. “Open photos” picks from your phone library or imports files and folders. Photos kept only in iCloud or another cloud may need time to download to the device first. You can also add PICOLLA to your home screen.',
    '요금이 드나요?': 'Does it cost anything?',
    '아니요. PICOLLA는 결제 없이 사용할 수 있습니다.': 'No. PICOLLA can be used without any payment.',
    '사진을 모아, 한 장으로': 'Gather your photos into one print',
    '콜라주에 쓰는 원본 사진은 내 기기에서 처리합니다. \'내 완성작 소개하기\'에서 공개에 동의해 보내신 이미지와 소개만 운영자 확인 후 갤러리에 공개합니다.':
      'Source photos are processed on your device. Only images and notes you send with consent through “Share your piece” appear in the gallery, after review.',

    /* editor chrome */
    '사진 0장': '0 photos',
    '구도 30개 보기': 'Browse 30 layouts',
    '구도 바꾸기 · 30개': 'Change layout · 30',
    '이미지 저장': 'Save image',
    '사진집': 'Photo book',
    '기념 액자': 'Keepsake frame',
    '포스터': 'Poster',
    '작품 설정': 'Piece settings',
    '가로 위치': 'Horizontal position',
    '세로 위치': 'Vertical position',
    '대표 사진으로 쓰기': 'Use as the lead photo',
    '사진 전체 담기': 'Fit the whole photo',
    '칸에 꽉 채우기 (일부 잘림)': 'Fill the frame (crops edges)',
    '작품에서 빼기': 'Remove from the piece',
    '닫기': 'Close',
    '구도': 'Layout',
    '모양 글자': 'Letter',
    '크기': 'Size',
    '인스타': 'Instagram',
    '스토리': 'Story',
    '정사각': 'Square',
    '고화질 공유 · 3600px': 'High quality · 3600px',
    '세로 고화질 · 3600px': 'Portrait high quality · 3600px',
    '고화질 확대 · 4800px': 'Large · 4800px',
    '큰 작품 · 6000px': 'Oversize · 6000px',
    '사진 인화 · 1800px': 'Photo print · 1800px',
    'A4 세로': 'A4 portrait',
    'A4 가로': 'A4 landscape',
    '제목': 'Title',
    '작고 단정하게': 'Small and quiet',
    '사진만 담기': 'Photos only',
    '제목 강조': 'Emphasized title',
    '제목 위치': 'Title position',
    '아래': 'Below',
    '위': 'Above',
    '가운데 (이미지 위)': 'Center (over the image)',
    '간격': 'Spacing',
    '작품 배경': 'Backdrop',
    '구도 전용 배경': 'Layout backdrop',
    '단색': 'Solid color',
    '웜 에스프레소': 'Warm espresso',
    '다크 버건디': 'Dark burgundy',
    '미드나잇 블루': 'Midnight blue',
    '다크 에메랄드': 'Dark emerald',
    '앤티크 골드': 'Antique gold',
    '투명': 'Transparent',
    '분위기': 'Mood',
    '원본': 'Original',
    '세피아': 'Sepia',
    '흑백': 'Monochrome',
    '영화': 'Cinematic',
    '사진 배치': 'Photo order',
    '색감이 어울리게': 'Harmonized color',
    '불러온 순서대로': 'As imported',
    '대표 사진을 조금 크게': 'Lead photo slightly larger',
    '옵션': 'Options',
    '그림자': 'Shadow',
    '날짜 인쇄': 'Print date',
    '날짜순 (촬영일 우선)': 'By date (capture first)',
    '설정만 처음으로': 'Reset settings only',
    '사진 더하기': 'Add photos',
    '사진 추가': 'Add photos',
    '사진 살펴보기': 'Review photos',
    '제외한 사진 되돌리기': 'Restore removed photos',
    '사진을 눌러 대표 사진이나 잘라낼 위치를 바꿀 수 있어요.':
      'Tap a photo to set it as the lead or change its crop.',
    '사진 되돌리기': 'Restore photo',
    '추천 스타일': 'Suggested styles',
    '설정 실행 취소': 'Undo setting',
    '설정 다시 실행': 'Redo setting',
    '손보기': 'Adjust',

    /* editor dialogs */
    '어디에서 가져올까요?': 'Where should we look?',
    '새 작품에 담을 사진을 골라 주세요.': 'Choose the photos for your new piece.',
    '휴대폰 사진 보관함 또는 이미지 파일': 'Phone photo library or image files',
    '파일 앱이나 컴퓨터의 사진 폴더': 'A photo folder from Files or your computer',
    '사진·폴더 접근을 물으면 선택한 항목의 접근을 허용해 주세요. 원본 사진은 바꾸지 않습니다. iCloud 사진은 기기로 내려받는 시간이 필요할 수 있어요.':
      'If you are asked for access to photos or folders, allow it for the items you selected. Originals are never changed. Photos kept in iCloud may need time to download first.',
    '사진을 준비하고 있어요': 'Preparing your photos',
    '선택한 사진을 기다리는 중입니다.': 'Waiting for the photos you selected.',
    '취소': 'Cancel',
    '새로 시작할까요?': 'Start over?',
    '현재 작업의 사진과 설정을 모두 비웁니다. 원본 사진과 이미 저장한 파일은 그대로 남습니다.':
      'This clears every photo and setting in the current piece. Your original photos and saved files stay untouched.',
    '남기고 싶은 작품은 먼저 "이미지 저장"으로 내려받아 두세요.':
      'Save any piece you want to keep with “Save image” first.',
    '계속 작업하기': 'Keep working',
    '비우고 새로 시작': 'Clear and start over',
    '모든 구도': 'All layouts',
    '원하는 모양을 누르면 바로 적용됩니다.': 'Tap a layout to apply it right away.',
    '작품이 준비됐어요': 'Your piece is ready',
    '이미지를 내려받거나 공유해서 간직하세요.':
      'Download or share the image to keep it.',
    '이미지 내려받기': 'Download image',
    '파일명': 'Filename',
    '공유하기': 'Share',
    '사진 앱에 저장': 'Save to Photos',
    '기기에 파일로 저장': 'Save a file',
    '이미지 열어 길게 눌러 저장': 'Open image, then long-press to save',
    '이미지를 새 화면에 열면 길게 눌러 ‘사진에 저장’을 고를 수 있어요.':
      'Open the image, then press and hold it and choose “Save to Photos”.',
    '공유를 열지 못했습니다. 아래 미리보기 이미지를 길게 눌러 ‘사진에 저장’을 고르거나, 이미지 다운로드를 이용해 주세요.':
      'Could not open sharing. Press and hold the preview below and choose “Save to Photos”, or download the image instead.',
    '‘사진 앱에 저장’을 누르면 공유 시트가 열립니다.': 'Tap “Save to Photos” to open the share sheet.',
    '아이폰에서는 ‘사진 앱에 저장’을 누른 뒤 공유 시트에서 ‘이미지 저장’을 고르세요. 미리보기 이미지를 길게 눌러 ‘사진에 저장’을 골라도 됩니다.':
      'On iPhone, tap “Save to Photos” and choose “Save image” in the share sheet. You can also press and hold the preview and choose “Save to Photos”.',
    '하위 폴더 사진 포함': 'Include photos in subfolders',
    '나의 한 장을 소개해요': 'Share your piece',
    '저장한 완성작 한 장을 골라 주세요. 아래 미리보기의 이미지와 작성한 소개만 보내며, 운영자가 확인한 뒤 공개합니다. 원본 사진 묶음은 전송하지 않습니다.':
      'Choose one finished image. Only the image below and the note you write are sent; the curator reviews it before it appears. Your source photos are never uploaded.',
    '저장한 완성작 고르기': 'Choose a finished image',
    '다른 완성작 고르기': 'Choose another image',
    '작품 제목': 'Piece title',
    '이름 (닉네임)': 'Name (nickname)',
    '한 줄 설명': 'One-line note',
    '선택한 완성작과 소개를 공개하는 데 동의합니다': 'I agree to publish this image and note.',
    '완성작 보내기': 'Send piece',
    '남길 순간을 골라 보세요': 'Choose the moments to keep',
    '추천은 참고만 해 주세요. 사진의 의미는 직접 정할 수 있어요.':
      'Suggestions are a guide only. You decide what a photo means.',
    '사진을 누르면 원본을 크게 볼 수 있어요. 제외해도 원본 파일은 바뀌지 않습니다.':
      'Tap a photo to see it larger. Removing one never changes the original file.',
    '지금은 제외를 추천할 사진이 없어요. 사진함에서 직접 골라 편집할 수 있어요.':
      'No photos to suggest removing right now. Pick any photo in the shelf to edit.',
    '모두 그대로 담기': 'Keep all as they are',
    '선택한 사진 빼기': 'Remove selected photos',
    '제외 후보': 'Suggested to remove',
    '남길 비교 사진': 'Similar photo to keep',

    /* attribute copy */
    '구도 분류': 'Layout groups',
    '저장 형식': 'Save format',
    '작품 크기': 'Piece size',
    '제목 표현': 'Title style',
    '작은 글': 'Subtitle',
    '직접 고르기': 'Pick a color',
    '사용자 지정 배경색': 'Custom backdrop color',
    '사진 순서': 'Photo order',
    '사진함': 'Photo shelf',
    '최근 불러온 폴더의 사진 수': 'Photo counts in the last imported folder',
    '콜라주에 포함된 사진': 'Photos in the collage',
    '콜라주 편집': 'Collage editor',
    '콜라주 미리보기. 사진을 누르면 위치를 조절할 수 있습니다.':
      'Collage preview. Tap a photo to adjust its position.',
    '사진 불러오기 진행률': 'Photo import progress',
    '확인할 원본 사진': 'Original photo to inspect',
    '저장할 콜라주': 'Collage to save',
    '갤러리에 보낼 완성작 미리보기': 'Preview of the piece to publish',
    '앨범 제목': 'Album title',
    '날짜 또는 장소': 'Date or place',
    '예: 2026 겨울 수련회': 'e.g. Winter retreat 2026',
    '갤러리에 보일 이름': 'Name shown in the gallery',
    '어떤 사진인지 한 줄로': 'A line about these photos',
    '에디토리얼 · 화보': 'Editorial · Feature',
    '아날로그 · 필름': 'Analog · Film',
    '기하학 · 조형': 'Geometry · Form',
    '격자 · 아카이브': 'Grid · Archive',
    '액자 · 스튜디오': 'Frames · Studio',
    '스튜디오 배경': 'Studio backdrops',
    '흰색': 'White',
    '크림색': 'Cream',
    '진회색': 'Charcoal',
    '검정': 'Black',

    /* layout notes */
    '사진을 자르지 않고 원래 비율로': 'Every photo at its own shape, never cropped',
    '인화 사진을 겹쳐 쌓은 판': 'Prints stacked into a pile',
    '가로 줄에 사진 전체 담기': 'Every photo in even rows',
    '세로 줄에 사진 전체 담기': 'Every photo in even columns',
    '대표 사진과 나머지 사진을 함께': 'A lead photo beside the rest',
    '대표 사진 아래에 추억 모으기': 'Memories gathered under a lead photo',
    '여백과 제목이 있는 한 장': 'One print with margins and a title',
    '대표 사진과 작은 사진을 신문처럼': 'A lead photo and small prints, front-page style',
    '사진을 차례로 담은 필름 시트': 'Photos in sequence on a film sheet',
    '사진 수에 맞춰 이어지는 필름': 'A film strip that follows the photo count',
    '날짜 순서대로 모아 보는 기록': 'A record gathered in date order',
    '작품 전체를 하나의 검은 액자로': 'The whole piece in a single black frame',
    '작품 전체를 하나의 금색 액자로': 'The whole piece in a single gold frame',
    '작품 전체를 하나의 나무 액자로': 'The whole piece in a single wood frame',
    '작품 전체를 하나의 밝은 오크 액자로': 'The whole piece in a single pale oak frame',
    '둥근 아치 창으로 잘린 화보': 'A feature cropped by an arched window',
    '큰 사진 두 장과 나머지의 균형': 'Two large prints balanced by the rest',
    '사진으로 미리 보고 선택하세요': 'Preview each layout with your photos',

    /* editor messages and toasts */
    '전체': 'All',
    '추가': 'Add',
    '불러오기': 'Import',
    '사진을 다시 담았습니다.': 'Photo restored.',
    '사진 한 장을 작품에서 뺐습니다.': 'One photo removed from the piece.',
    '한 작품에는 최대 500장까지 담을 수 있어요.': 'One piece holds up to 500 photos.',
    '불러오기 취소': 'Cancel import',
    '불러오기를 취소했습니다. 기존 작업은 그대로입니다.': 'Import cancelled. Your current work is unchanged.',
    '사진 선택을 기다리고 있어요': 'Waiting for you to choose photos',
    '기기에서 사진을 준비하고 있어요': 'Preparing photos on your device',
    '사진을 불러오고 있어요': 'Importing photos',
    '사진 목록을 확인하고 있어요': 'Reading the photo list',
    '폴더에서 사진을 찾고 있어요': 'Looking for photos in the folder',
    '열 수 있는 사진을 찾는 중': 'Looking for photos that can be opened',
    '준비 중 · 아직 진행률을 알 수 없습니다': 'Preparing · progress not known yet',
    '클라우드 파일을 기다리는 동안에는 진행률 대신 경과 시간을 보여 드립니다.':
      'While cloud files download, elapsed time is shown instead of a percentage.',
    '사진이나 폴더를 선택해 주세요. iCloud 사진은 기기에 내려받는 시간이 필요할 수 있어요.':
      'Choose photos or a folder. Photos kept in iCloud may need time to download first.',
    '기존 작업은 새 사진이 준비될 때까지 그대로 유지합니다.': 'Your current work stays as it is until the new photos are ready.',
    '사진을 읽고 미리보기용으로 준비합니다. 클라우드 파일은 시간이 더 걸릴 수 있어요.':
      'Reading the photos and preparing previews. Cloud files can take longer.',
    '사진 선택이 끝나면 자동으로 불러옵니다. iCloud 다운로드 진행률은 브라우저에서 알 수 없어요. 기다리거나 불러오기를 취소할 수 있습니다.':
      'Import starts as soon as you finish choosing. The browser cannot report iCloud download progress, so you can wait or cancel the import.',
    '사진을 불러오지 못했습니다. 기기에 다운로드된 사진인지, 지원되는 이미지인지 확인한 뒤 다시 선택해 주세요. 기존 작업은 그대로입니다.':
      'The photos could not be imported. Check that they are downloaded to the device and in a supported format, then choose again. Your current work is unchanged.',
    '불러오는 중 문제가 생겼습니다. 기존 작업은 그대로입니다. 사진을 다시 선택해 주세요.':
      'Something went wrong while importing. Your current work is unchanged. Please choose the photos again.',
    '사진을 모두 비웠습니다. 새로운 사진으로 시작하세요.': 'Everything is cleared. Start with new photos.',
    '사진 선택창을 열지 못했습니다. 다시 눌러 주세요.': 'Could not open the photo picker. Please try again.',
    '이 브라우저에서는 폴더 대신 사진을 여러 장 선택해 주세요.':
      'This browser cannot open folders — choose several photos instead.',
    '현재 작품에 사진을 더합니다.': 'Adds photos to the current piece.',
    '최대 500장. 새 사진으로 바꿉니다. 새 사진을 다 읽을 때까지 현재 작업은 유지됩니다.':
      'Up to 500 photos. Replaces the current piece, which stays intact until the new photos are read.',
    '최대 500장까지, 사진 보관함에서 고르거나 폴더를 열 수 있어요.':
      'Up to 500 photos — pick from your library or open a folder.',
    '이 구도는 전용 액자를 사용합니다. 아래에서 액자 안쪽 색을 바꿀 수 있어요.':
      'This layout uses its own frame. You can change the mat color below.',
    '이 구도는 고유의 종이·필름·스튜디오 배경을 사용합니다.':
      'This layout brings its own paper, film or studio backdrop.',
    '지금: 투명 (PNG로 저장할 때만)': 'Now: transparent (PNG only)',
    '공유 메뉴에서 선택한 곳으로 보냈습니다.': 'Sent to the place you chose in the share sheet.',
    '공유를 열지 못했습니다. 이미지 다운로드를 이용해 주세요.': 'Could not open sharing. Please download the image instead.',
    '저장할 이미지를 만들고 있어요…': 'Building the image to save…',
    '이미지가 준비됐습니다. 저장 방법을 선택하세요.': 'The image is ready. Choose how to save it.',
    '이미지 다운로드를 눌러 저장하세요. 사진이 새 화면에 열리면 이미지를 길게 눌러 저장할 수 있어요.':
      'Tap “Download image” to save it. If the photo opens in a new screen, press and hold the image to save it.',
    '사진 앱에 담으려면 공유 메뉴에서 ‘이미지 저장’을 선택하세요. 파일로 내려받을 수도 있어요.':
      'To keep it in Photos, choose “Save image” in the share sheet. You can also download the file.',
    '원본 사진 또는 저장 이미지를 준비하지 못했습니다. 기존 작업은 그대로입니다. 출력 크기를 줄이거나 원본 사진을 기기에 다운로드한 뒤 다시 저장해 주세요.':
      'The source photos or the saved image could not be prepared. Your current work is unchanged. Try a smaller output size, or download the originals to the device and save again.',
    '일부 하위 폴더를 읽지 못했습니다.': 'Some subfolders could not be read.',
    '성공': 'Done',

    /* import errors surfaced inside the progress dialog */
    '지원하지 않는 파일': 'Unsupported file',
    '사진 크기를 읽지 못했습니다.': 'Could not read the photo size.',
    '미리보기를 만들지 못했습니다.': 'Could not build the preview.',
    '미리보기를 읽지 못했습니다.': 'Could not read the preview.',
    '촬영일을 읽지 못했습니다.': 'Could not read the capture date.',
    '파일을 읽는 시간이 너무 오래 걸립니다.': 'Reading the file took too long.',
    '사진을 해석하는 시간이 너무 오래 걸립니다.': 'Decoding the photo took too long.',
    '미리보기 생성 시간이 너무 오래 걸립니다.': 'Building the preview took too long.',
    '폴더 목록을 읽는 시간이 너무 오래 걸립니다.': 'Reading the folder list took too long.',
    '이미지 저장 시간이 너무 오래 걸립니다.': 'Saving the image took too long.',
    '원본 사진을 다시 읽지 못했습니다.': 'Could not read the source photo again.',
    '원본 사진 크기를 읽지 못했습니다.': 'Could not read the source photo size.',
    '원본 사진 준비 시간이 너무 오래 걸립니다.': 'Preparing the source photos took too long.',
    '원본 사진을 준비하지 못했습니다.': 'Could not prepare the source photos.',
    '저장용 사진을 읽지 못했습니다.': 'Could not read the photo for saving.',
    '이미지를 만들지 못했습니다.': 'Could not build the image.',
    '선택한 출력 크기의 원본 사진이 기기 메모리 한도를 넘습니다.':
      'The source photos at this output size exceed the device memory limit.',
    '사진 불러오기를 취소했습니다.': 'The photo import was cancelled.',
    '선택한 폴더': 'Selected folder',
    '예시 사진 20장': '20 sample photos',
    '예시 콜라주': 'Sample collage',
    '나의 콜라주': 'My Collage',
    '시간을 따라 모은 순간': 'Moments Along Time',
    '우리의 순간을 기록하다': 'Moments we keep',
    '날짜 없음': 'No date',
    '촬영일': 'Capture date',
    '파일 날짜': 'File date',
    '촬영일로 정리한 월별 기록': 'A monthly record by capture date',

    /* photo review */
    '얼굴 위치 확인 완료 · 단체사진과 대표로 고른 사진을 우선합니다.':
      'Face check complete · group shots and the lead photo come first.',
    '작품이 완성됐어요. 얼굴 위치와 사진 후보를 확인하고 있어요.':
      'Your piece is ready. Checking faces and photo suggestions.',
    '얼굴 위치를 자동 확인하지 못했어요. 사진을 눌러 잘린 부분을 살펴볼 수 있어요.':
      'Faces could not be checked automatically. Tap a photo to inspect its crop.',
    '거의 같은 장면이 있어요. 함께 보고 고르세요.': 'Nearly the same scene. Compare and choose.',
    '선명도가 낮아 보여요. 의도한 느낌인지 확인해 주세요.': 'Looks a little soft. Check that this is intended.',
    '되돌리면 500장을 넘습니다. 추가한 사진을 먼저 정리해 주세요.':
      'Restoring would pass 500 photos. Remove some of the added photos first.',

    /* counted and composed messages */
    '사진 {n}장': vars => photos(vars),
    '{n}장': vars => photos(vars),
    '{n} / 500장': vars => `${vars.n} / 500 ${count(vars.n) === 1 ? 'photo' : 'photos'}`,
    '{n}초 경과': vars => `${vars.n}s elapsed`,
    '구도 바꾸기 · {n}개': vars => `Change layout · ${vars.n}`,
    '{name} · 사진 {n}장': vars => `${vars.name} · ${photos(vars)}`,
    '{name} 구도 선택': vars => `Select the ${vars.name} layout`,
    '{file} 편집': vars => `Edit ${vars.file}`,
    '지금: {name} — 가운데 조명이 있는 스튜디오 배경':
      vars => `Now: ${vars.name} — studio backdrop with a center light`,
    '지금: 단색 {color}': vars => `Now: solid ${vars.color}`,
    '{n} / {total}장 확인': vars => `${vars.n} / ${vars.total} checked`,
    '{n}장 읽기 실패': vars => `${photos(vars)} could not be read`,
    '{n}장을 추가했습니다. 현재 사진 {total}장.':
      vars => `${photos(vars)} added · ${vars.total} in the piece now.`,
    '{n}장을 불러왔습니다. 현재 사진 {total}장.':
      vars => `${photos(vars)} imported · ${vars.total} in the piece now.`,
    '{n}장은 읽지 못했습니다. iCloud 사진을 기기에 다운로드한 뒤 다시 시도해 주세요.':
      vars => `${photos(vars)} could not be read. Download them from iCloud and try again.`,
    '중복 {n}장은 제외했습니다.': vars => `${vars.n} duplicate${count(vars.n) === 1 ? '' : 's'} skipped.`,
    '선택한 사진 {n}장이 이미 들어 있어 추가하지 않았습니다.':
      vars => `Already in the piece: ${photos(vars)}. Nothing was added.`,
    '이 폴더 {n}장': vars => `This folder: ${photos(vars)}`,
    '이 폴더 {direct}장 · 하위 폴더 {nested}장':
      vars => `This folder: ${photos({n: vars.direct})} · subfolders: ${vars.nested}`,
    '총 {n}장 {action}': vars => `${vars.action} ${photos(vars)}`,
    '{n}장을 찾았습니다. 하위 폴더도 확인하고 있어요.':
      vars => `${photos(vars)} found. Checking subfolders too.`,
    '{name} · {n}장': vars => `${vars.name} · ${photos(vars)}`,
    '{name} · {n}장 · 하위 {nested}장':
      vars => `${vars.name} · ${photos(vars)} · ${vars.nested} in subfolders`,
    '{path} · {n}장': vars => `${vars.path} · ${photos(vars)}`,
    '한 작품에는 최대 {max}장까지 담을 수 있어요. 현재 {n}장으로, {left}장까지 더할 수 있습니다. 기존 작업은 그대로입니다.':
      vars => `One piece holds up to ${vars.max} photos. With ${vars.n} already in it, you can add ${vars.left} more. Your current work is unchanged.`,
    '한 작품에는 최대 {max}장까지 담을 수 있어요. {n}장을 선택했습니다. 500장 이내로 다시 골라 주세요. 기존 작업은 그대로입니다.':
      vars => `One piece holds up to ${vars.max} photos. You chose ${vars.n}. Please choose again within 500. Your current work is unchanged.`,
    '선명하게 저장할 원본 사진을 준비하고 있어요… {done} / {total}장':
      vars => `Preparing full-resolution photos for a sharp save… ${vars.done} / ${vars.total}`,
    '완성된 한 장을 만드는 중…': 'Making the finished print…',
    '한 장으로 담기 좋게 원본 사진을 선명하게 준비하고 있어요… {done} / {total}':
      vars => `Getting the photos sharp for one print… ${vars.done} / ${vars.total}`,
    '완성된 한 장이 준비됐습니다. 저장 방법을 고르세요.': 'Your finished print is ready. Choose how to save it.',
    '얼굴 위치 확인 {done} / {total}장 · 지금도 편집하고 저장할 수 있어요':
      vars => `Checking faces ${vars.done} / ${vars.total} · you can still edit and save`,
    '사진 살펴보기 · 추천 {n}장': vars => `Review photos · ${vars.n} suggested`,
    '선택한 {n}장 빼기': vars => `Remove ${photos(vars)}`,
    '{n}장을 작품에서 뺐어요. 원본은 그대로이며 되돌릴 수 있어요.':
      vars => `${photos(vars)} removed. The originals are untouched, and you can undo this.`,
    '월별 기록 · 파일 날짜로 정리한 사진 {n}장':
      vars => `Monthly record · ${photos(vars)} dated by file`
  }

  /* Strings assembled at runtime that are easier to catch as shapes than to
     rebuild at every call site. Checked only when no exact entry matched. */
  const PATTERNS = [
    [/^(.+) 구도 예시$/, m => `${text(m[1])} layout example`],
    [/^(.+) 구도 선택$/, m => `Select the ${text(m[1])} layout`],
    [/^(.+) 편집$/, m => `Edit ${m[1]}`],
    [/^사진 (\d[\d,]*)장$/, m => photos({n: m[1]})],
    [/^(\d[\d,]*) \/ 500장$/, m => `${m[1]} / 500 photos`]
  ]

  const has = key => Object.prototype.hasOwnProperty.call(EN, key)
  const fill = (template, vars) =>
    template.replace(/\{(\w+)\}/g, (whole, key) => (vars && vars[key] != null ? String(vars[key]) : whole))

  let lang = 'ko'

  /* The one translation entry point: a Korean source string, plus values for
     any {placeholders}. Unknown strings pass through untouched, so user text —
     titles, notes, file names — is never rewritten. */
  function text(source, vars) {
    if (typeof source !== 'string') return source
    if (lang !== 'en') return vars ? fill(source, vars) : source
    if (has(source)) {
      const value = EN[source]
      return typeof value === 'function' ? String(value(vars || {})) : fill(value, vars)
    }
    const core = source.trim()
    if (core !== source) {
      const inner = text(core, vars)
      if (inner !== core) return source.replace(core, inner)
    }
    for (const [pattern, build] of PATTERNS) {
      const match = core.match(pattern)
      if (match) return build(match)
    }
    return vars ? fill(source, vars) : source
  }

  /* ── the DOM layer ───────────────────────────────────────────────────── */
  const ATTRS = ['placeholder', 'aria-label', 'title', 'alt', 'label', 'content']
  const textSource = new Map()
  const attrSource = new Map()
  const korean = value => /[가-힣]/.test(value)
  const skip = node => !node || Boolean(node.closest && node.closest('[data-no-i18n],script,style,textarea'))

  /* Only a node that actually holds Korean is translated, so an English string
     is never translated twice and the Korean source is remembered for the way
     back. */
  function localizeTextNode(node) {
    if (skip(node.parentElement)) return
    const raw = node.nodeValue
    const core = raw.trim()
    if (!core) return
    if (lang === 'en') {
      if (!korean(core)) return
      const swapped = text(core)
      if (swapped === core) return
      textSource.set(node, raw)
      const at = raw.indexOf(core)
      node.nodeValue = raw.slice(0, at) + swapped + raw.slice(at + core.length)
    } else {
      const source = textSource.get(node)
      if (source === undefined) return
      textSource.delete(node)
      if (node.nodeValue !== source) node.nodeValue = source
    }
  }

  function localizeAttr(element, name) {
    if (skip(element)) return
    const raw = element.getAttribute(name)
    if (!raw || !raw.trim()) return
    if (lang === 'en') {
      if (!korean(raw)) return
      const swapped = text(raw)
      if (swapped === raw) return
      let map = attrSource.get(element)
      if (!map) { map = new Map(); attrSource.set(element, map) }
      map.set(name, raw)
      element.setAttribute(name, swapped)
    } else {
      const map = attrSource.get(element)
      if (!map || map.get(name) === undefined) return
      const source = map.get(name)
      map.delete(name)
      if (!map.size) attrSource.delete(element)
      if (element.getAttribute(name) !== source) element.setAttribute(name, source)
    }
  }

  function localizeElement(element) {
    if (element.nodeType !== 1 || skip(element)) return
    for (const name of ATTRS) if (element.hasAttribute(name)) localizeAttr(element, name)
  }

  function apply(root) {
    const start = root && root.nodeType === 9 ? root.body : root
    if (!start) return
    if (start.nodeType === 3) { localizeTextNode(start); return }
    if (start.nodeType === 1) localizeElement(start)
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    let node
    while ((node = walker.nextNode())) {
      if (node.nodeType === 3) localizeTextNode(node)
      else localizeElement(node)
    }
  }

  function prune() {
    for (const node of textSource.keys()) if (!node.isConnected) textSource.delete(node)
    for (const element of attrSource.keys()) if (!element.isConnected) attrSource.delete(element)
  }

  const switches = () => document.querySelectorAll('[data-set-lang]')
  function paintSwitches() {
    for (const button of switches()) {
      const on = button.dataset.setLang === lang
      button.setAttribute('aria-pressed', String(on))
      button.toggleAttribute('data-current', on)
    }
  }

  const listeners = []
  function on(event, handler) {
    listeners.push({ event, handler })
    return () => {
      const index = listeners.findIndex(item => item.handler === handler)
      if (index >= 0) listeners.splice(index, 1)
    }
  }

  function set(next, options = {}) {
    if (next !== 'ko' && next !== 'en') return
    const changed = next !== lang
    lang = next
    document.documentElement.lang = next
    document.title = text('PICOLLA — 사진 콜라주 만들기 | 사진을 모아 한 장으로')
    const description = document.querySelector('meta[name="description"]')
    if (description) {
      description.setAttribute('content', text('사진 콜라주 만들기, PICOLLA. 휴대폰 사진이나 폴더에서 골라 서른 가지 구도로 한 장에 담는 포토 콜라주 웹앱. 설치 없이 브라우저에서 바로 사용하세요.'))
    }
    const canonical = document.querySelector('link[rel="canonical"]')
    if (canonical) {
      canonical.setAttribute('href', next === 'en'
        ? 'https://picolla.with4him.workers.dev/?lang=en'
        : 'https://picolla.with4him.workers.dev/')
    }
    if (options.persist !== false) {
      try { localStorage.setItem(STORE, next) } catch {}
    }
    paintSwitches()
    apply(document.body)
    prune()
    for (const { event, handler } of listeners.slice()) {
      if (event === 'change' && changed) {
        try { handler(lang) } catch (error) { console.error(error) }
      }
    }
  }

  function detect() {
    try {
      const asked = new URLSearchParams(location.search).get('lang')
      if (asked === 'ko' || asked === 'en') return asked
    } catch {}
    try {
      const saved = localStorage.getItem(STORE)
      if (saved === 'ko' || saved === 'en') return saved
    } catch {}
    const list = navigator.languages && navigator.languages.length
      ? navigator.languages
      : [navigator.language]
    const first = String((list && list[0]) || '')
    return first.toLowerCase().startsWith('ko') ? 'ko' : 'en'
  }

  /* ── wiring ──────────────────────────────────────────────────────────── */
  lang = detect()
  document.documentElement.lang = lang
  document.title = text('PICOLLA — 사진 콜라주 만들기 | 사진을 모아 한 장으로')

  const start = () => {
    paintSwitches()
    apply(document.body)
    if (lang !== 'ko') prune()
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true })
  else start()

  document.addEventListener('click', event => {
    const button = event.target.closest && event.target.closest('[data-set-lang]')
    if (!button) return
    event.preventDefault()
    set(button.dataset.setLang)
  })

  /* Anything the editor writes after the first pass — toasts, photo counts,
     layout cards — is translated as it lands. */
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') localizeAttr(record.target, record.attributeName)
      else if (record.type === 'childList') {
        for (const node of record.addedNodes) {
          if (node.nodeType === 3) localizeTextNode(node)
          else if (node.nodeType === 1) apply(node)
        }
      } else if (record.type === 'characterData') localizeTextNode(record.target)
    }
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS
  })

  window.PicollaLang = {
    get lang() { return lang },
    set,
    text,
    apply,
    onChange: handler => on('change', handler)
  }
})()
