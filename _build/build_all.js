const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const THUMB_DIR = path.join(ROOT, 'thumbs');
const THUMB_W = 400;
const Q = 75;

// Increase video limit to 500MB to include more
const MAX_VIDEO_SIZE = 500 * 1024 * 1024;
// Burst dedup: photos within N seconds = same burst → keep only 1
const BURST_WINDOW_SEC = 8;
// Perceptual hash size (tiny thumbnail for comparison)
const HASH_SIZE = 8;
// Similarity threshold (lower = more strict, 0-1 scale)
const SIMILARITY_THRESHOLD = 0.88;

const SECTIONS = [
    { key: 'highlights', dir: path.join(ROOT, 'newtelegram'), folder: 'newtelegram', skipDedup: true },
    { key: 'root', dir: ROOT, folder: '.', isRoot: true },
    { key: 'day2-atv', dir: path.join(ROOT, 'Day 2 _ ATV motor'), folder: 'Day 2 _ ATV motor' },
    { key: 'day2-pool', dir: path.join(ROOT, 'Day 2 _ Pool Party'), folder: 'Day 2 _ Pool Party' },
    { key: 'day4-nusa', dir: path.join(ROOT, 'Day 4 - Nusa Penida'), folder: 'Day 4 - Nusa Penida' },
    { key: 'day5-hanoi', dir: path.join(ROOT, 'Day 5 _ Bali - Ha Noi'), folder: 'Day 5 _ Bali - Ha Noi' },
];

// Extract timestamp from filename like "20260124_090114" or "IMG_4068"
function extractTimestamp(filename) {
    const m = filename.match(/(\d{8})_(\d{6})/);
    if (m) {
        const y = m[1].slice(0, 4), mo = m[1].slice(4, 6), d = m[1].slice(6, 8);
        const h = m[2].slice(0, 2), mi = m[2].slice(2, 4), s = m[2].slice(4, 6);
        return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}`).getTime() / 1000;
    }
    // For IMG_XXXX, use the number as a sequence
    const m2 = filename.match(/IMG_(\d+)/i);
    if (m2) return parseInt(m2[1]);
    return 0;
}

// Compute perceptual hash of an image (tiny grayscale fingerprint)
async function computeHash(filepath) {
    try {
        const { data } = await sharp(filepath)
            .resize(HASH_SIZE, HASH_SIZE, { fit: 'fill' })
            .grayscale()
            .raw()
            .toBuffer({ resolveWithObject: true });
        return Array.from(data);
    } catch (e) {
        return null;
    }
}

// Compare two hashes (0 = identical, 1 = completely different)
function hashDistance(h1, h2) {
    if (!h1 || !h2 || h1.length !== h2.length) return 1;
    let diff = 0;
    for (let i = 0; i < h1.length; i++) {
        diff += Math.abs(h1[i] - h2[i]);
    }
    return diff / (h1.length * 255);
}

// Deduplicate images: remove bursts + visually similar
async function deduplicateImages(imgFiles, dir) {
    if (imgFiles.length <= 3) return imgFiles; // Don't dedup tiny sets

    console.log(`    Deduplicating ${imgFiles.length} images...`);

    // Step 1: Group by timestamp bursts
    const sorted = [...imgFiles].sort((a, b) => extractTimestamp(a) - extractTimestamp(b));
    const groups = [];
    let currentGroup = [sorted[0]];

    for (let i = 1; i < sorted.length; i++) {
        const ts1 = extractTimestamp(sorted[i - 1]);
        const ts2 = extractTimestamp(sorted[i]);
        if (ts2 - ts1 <= BURST_WINDOW_SEC && ts1 > 0) {
            currentGroup.push(sorted[i]);
        } else {
            groups.push(currentGroup);
            currentGroup = [sorted[i]];
        }
    }
    groups.push(currentGroup);

    // Step 2: From each burst group, pick the best (largest file = highest quality)
    const afterBurst = [];
    for (const group of groups) {
        if (group.length === 1) {
            afterBurst.push(group[0]);
        } else {
            // Pick the largest file (likely best quality/least blurry)
            const best = group.reduce((a, b) => {
                const sA = fs.statSync(path.join(dir, a)).size;
                const sB = fs.statSync(path.join(dir, b)).size;
                return sA >= sB ? a : b;
            });
            afterBurst.push(best);
            console.log(`      Burst: kept 1 of ${group.length} (${group.map(f => f.slice(-12)).join(', ')})`);
        }
    }

    console.log(`    After burst dedup: ${afterBurst.length} (removed ${imgFiles.length - afterBurst.length})`);

    // Step 3: Perceptual hash similarity check on remaining
    const hashes = [];
    for (const f of afterBurst) {
        const h = await computeHash(path.join(dir, f));
        hashes.push({ file: f, hash: h });
    }

    const kept = [];
    const removed = new Set();

    for (let i = 0; i < hashes.length; i++) {
        if (removed.has(i)) continue;
        kept.push(hashes[i].file);
        for (let j = i + 1; j < hashes.length; j++) {
            if (removed.has(j)) continue;
            const dist = hashDistance(hashes[i].hash, hashes[j].hash);
            if (1 - dist >= SIMILARITY_THRESHOLD) {
                removed.add(j);
                console.log(`      Similar: ${hashes[j].file.slice(-15)} ~ ${hashes[i].file.slice(-15)} (${((1 - dist) * 100).toFixed(0)}%)`);
            }
        }
    }

    console.log(`    After visual dedup: ${kept.length} (removed ${afterBurst.length - kept.length} similar)`);
    return kept;
}

async function processSection(section) {
    const outDir = path.join(THUMB_DIR, section.key);
    fs.mkdirSync(outDir, { recursive: true });

    const allFiles = fs.readdirSync(section.dir);

    // Get images
    let imgFiles = allFiles.filter(f => /\.jpe?g$/i.test(f)).sort();
    // Get videos (MP4 AND MOV)
    const vidFiles = allFiles.filter(f => /\.(mp4|mov)$/i.test(f)).sort();

    console.log(`[${section.key}] ${imgFiles.length} images, ${vidFiles.length} videos`);

    // Deduplicate images (skip for curated highlight sections)
    if (!section.skipDedup) {
        imgFiles = await deduplicateImages(imgFiles, section.dir);
    } else {
        console.log(`    Skipping dedup (curated section): ${imgFiles.length} images kept`);
    }

    // Process thumbnails
    const images = [];
    for (let i = 0; i < imgFiles.length; i++) {
        const f = imgFiles[i];
        const src = path.join(section.dir, f);
        const thumbName = f.toLowerCase().replace(/\.jpeg$/i, '.jpg');
        const dest = path.join(outDir, thumbName);

        try {
            if (!fs.existsSync(dest)) {
                const buf = await sharp(src)
                    .resize({ width: THUMB_W, withoutEnlargement: true })
                    .jpeg({ quality: Q })
                    .toBuffer();
                fs.writeFileSync(dest, buf);
            }
            const meta = await sharp(dest).metadata();
            images.push({
                type: 'image',
                file: f,
                thumb: `thumbs/${section.key}/${thumbName}`,
                src: `${section.folder}/${f}`,
                w: meta.width, h: meta.height
            });
        } catch (e) {
            console.error(`  FAIL img: ${f} - ${e.message}`);
        }
    }

    // Process videos — use web-optimized versions from manifest
    const manifestPath = path.join(ROOT, '_build', 'video_manifest.json');
    let manifest = {};
    if (fs.existsSync(manifestPath)) {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    }
    const webVids = manifest[section.key] || [];
    const webVidMap = {};
    for (const wv of webVids) {
        webVidMap[wv.original] = wv;
    }

    const videos = [];
    for (const f of vidFiles) {
        const src = path.join(section.dir, f);
        const stat = fs.statSync(src);
        if (stat.size > MAX_VIDEO_SIZE) {
            console.log(`  SKIP video (${(stat.size / 1024 / 1024).toFixed(0)}MB > 500MB): ${f}`);
            continue;
        }

        const webVersion = webVidMap[f];
        if (webVersion) {
            // Use web-optimized: preview for gallery, full for lightbox
            const previewExists = fs.existsSync(path.join(ROOT, webVersion.preview));
            const fullExists = fs.existsSync(path.join(ROOT, webVersion.full));
            videos.push({
                type: 'video',
                file: f,
                src: fullExists ? webVersion.full : `${section.folder}/${f}`,
                preview: previewExists ? webVersion.preview : (fullExists ? webVersion.full : `${section.folder}/${f}`),
                sizeMB: Math.round(stat.size / 1024 / 1024)
            });
            console.log(`  VIDEO (web): ${f} → preview: ${previewExists ? 'OK' : 'MISS'}, full: ${fullExists ? 'OK' : 'MISS'}`);
        } else {
            // Fallback to original
            videos.push({
                type: 'video',
                file: f,
                src: `${section.folder}/${f}`,
                preview: `${section.folder}/${f}`,
                sizeMB: Math.round(stat.size / 1024 / 1024)
            });
            console.log(`  VIDEO (original): ${f} (${Math.round(stat.size / 1024 / 1024)}MB)`);
        }
    }

    // Interleave videos among images evenly
    const mixed = [...images];
    if (videos.length > 0 && images.length > 0) {
        const spacing = Math.max(1, Math.floor(images.length / (videos.length + 1)));
        videos.forEach((v, i) => {
            const insertAt = Math.min(spacing * (i + 1) + i, mixed.length);
            mixed.splice(insertAt, 0, v);
        });
    } else {
        mixed.push(...videos);
    }

    console.log(`  Final: ${images.length} images + ${videos.length} videos = ${mixed.length} total\n`);
    return { key: section.key, items: mixed, bannerVideos: videos };
}

async function main() {
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    const data = {};
    const banners = {};

    for (const s of SECTIONS) {
        if (!fs.existsSync(s.dir)) continue;
        const result = await processSection(s);
        data[result.key] = result.items;
        banners[result.key] = result.bannerVideos;
    }

    // Pick best banner videos for dividers (use web-optimized full versions)
    const bannerPicks = {};
    // Banner 1: between overview and ATV → use a root or ATV video
    const b1Options = [...(banners['root'] || []), ...(banners['day2-atv'] || [])];
    if (b1Options.length) bannerPicks['banner-1'] = b1Options[0].src;
    // Banner 2: between ATV and Pool → use pool party video
    const b2Options = banners['day2-pool'] || [];
    if (b2Options.length) bannerPicks['banner-2'] = b2Options[0].src;
    // Banner 3: before Nusa Penida → use nusa video
    const b3Options = banners['day4-nusa'] || [];
    if (b3Options.length) bannerPicks['banner-3'] = b3Options[0].src;

    const out = path.join(ROOT, 'gallery-data.js');
    const content = `// Auto-generated gallery data v3 (deduped + videos)\nconst GALLERY_DATA = ${JSON.stringify(data, null, 2)};\n\nconst BANNER_VIDEOS = ${JSON.stringify(bannerPicks, null, 2)};\n`;
    fs.writeFileSync(out, content);

    const totalImg = Object.values(data).reduce((s, arr) => s + arr.filter(x => x.type === 'image').length, 0);
    const totalVid = Object.values(data).reduce((s, arr) => s + arr.filter(x => x.type === 'video').length, 0);
    console.log(`=== FINAL: ${totalImg} images + ${totalVid} videos = ${totalImg + totalVid} total ===`);
    console.log(`Banner videos:`, bannerPicks);
}

main().catch(console.error);
