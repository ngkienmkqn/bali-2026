const { execSync, exec } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WEB_VIDS_DIR = path.join(ROOT, 'videos_web');

const SECTIONS = [
    { key: 'highlights', dir: path.join(ROOT, 'newtelegram'), folder: 'newtelegram' },
    { key: 'root', dir: ROOT, folder: '.' },
    { key: 'day2-atv', dir: path.join(ROOT, 'Day 2 _ ATV motor'), folder: 'Day 2 _ ATV motor' },
    { key: 'day2-pool', dir: path.join(ROOT, 'Day 2 _ Pool Party'), folder: 'Day 2 _ Pool Party' },
    { key: 'day4-nusa', dir: path.join(ROOT, 'Day 4 - Nusa Penida'), folder: 'Day 4 - Nusa Penida' },
    { key: 'day5-hanoi', dir: path.join(ROOT, 'Day 5 _ Bali - Ha Noi'), folder: 'Day 5 _ Bali - Ha Noi' },
];

// Web-optimized settings
// Gallery previews: 480p, 1.5Mbps, first 15 seconds only (for grid preview)
// Full videos: 720p, 2.5Mbps, full length (for lightbox)
const PREVIEW_SETTINGS = {
    height: 480,
    videoBitrate: '1500k',
    audioBitrate: '96k',
    maxDuration: 15, // seconds - short preview for gallery
};

const FULL_SETTINGS = {
    height: 720,
    videoBitrate: '2500k',
    audioBitrate: '128k',
    maxDuration: null, // full length
};

// Max source size to process (skip files > 500MB)
const MAX_SRC_SIZE = 500 * 1024 * 1024;

function runFFmpeg(inputPath, outputPath, settings) {
    const durationFlag = settings.maxDuration ? `-t ${settings.maxDuration}` : '';

    // H.264 with faststart for instant web playback
    const cmd = [
        'ffmpeg', '-y',
        '-i', `"${inputPath}"`,
        durationFlag,
        '-vf', `scale=-2:${settings.height}`,
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '28',
        '-maxrate', settings.videoBitrate,
        '-bufsize', `${parseInt(settings.videoBitrate) * 2}k`,
        '-c:a', 'aac',
        '-b:a', settings.audioBitrate,
        '-ac', '2',
        '-movflags', '+faststart',
        '-pix_fmt', 'yuv420p',
        `"${outputPath}"`
    ].filter(Boolean).join(' ');

    try {
        execSync(cmd, { stdio: 'pipe', timeout: 120000 }); // 2 min timeout per video
        return true;
    } catch (e) {
        console.error(`  FFMPEG ERROR: ${e.message.slice(0, 200)}`);
        return false;
    }
}

async function main() {
    // Verify ffmpeg
    try {
        execSync('ffmpeg -version', { stdio: 'pipe' });
    } catch {
        console.error('ffmpeg not found! Install it first.');
        process.exit(1);
    }

    fs.mkdirSync(WEB_VIDS_DIR, { recursive: true });

    let totalProcessed = 0;
    let totalSkipped = 0;
    const manifest = {}; // key -> [{original, preview, full}]

    for (const section of SECTIONS) {
        if (!fs.existsSync(section.dir)) continue;

        const sectionDir = path.join(WEB_VIDS_DIR, section.key);
        fs.mkdirSync(sectionDir, { recursive: true });

        const files = fs.readdirSync(section.dir).filter(f => /\.(mp4|mov)$/i.test(f));
        console.log(`\n[${section.key}] ${files.length} videos to process`);

        const sectionVids = [];

        for (const file of files) {
            const srcPath = path.join(section.dir, file);
            const stat = fs.statSync(srcPath);

            if (stat.size > MAX_SRC_SIZE) {
                console.log(`  SKIP (${Math.round(stat.size / 1024 / 1024)}MB): ${file}`);
                totalSkipped++;
                continue;
            }

            const baseName = path.parse(file).name;
            const previewPath = path.join(sectionDir, `${baseName}_preview.mp4`);
            const fullPath = path.join(sectionDir, `${baseName}_full.mp4`);

            console.log(`  Processing: ${file} (${Math.round(stat.size / 1024 / 1024)}MB)`);

            // Preview (for gallery grid) - 480p, 15s max
            if (!fs.existsSync(previewPath)) {
                process.stdout.write('    Preview... ');
                if (runFFmpeg(srcPath, previewPath, PREVIEW_SETTINGS)) {
                    const s = fs.statSync(previewPath);
                    console.log(`OK (${Math.round(s.size / 1024 / 1024)}MB)`);
                } else {
                    console.log('FAIL');
                }
            } else {
                console.log('    Preview: cached');
            }

            // Full (for lightbox) - 720p, full length
            if (!fs.existsSync(fullPath)) {
                process.stdout.write('    Full... ');
                if (runFFmpeg(srcPath, fullPath, FULL_SETTINGS)) {
                    const s = fs.statSync(fullPath);
                    console.log(`OK (${Math.round(s.size / 1024 / 1024)}MB)`);
                } else {
                    console.log('FAIL');
                }
            } else {
                console.log('    Full: cached');
            }

            sectionVids.push({
                original: file,
                preview: `videos_web/${section.key}/${baseName}_preview.mp4`,
                full: `videos_web/${section.key}/${baseName}_full.mp4`,
            });

            totalProcessed++;
        }

        manifest[section.key] = sectionVids;
    }

    // Save manifest
    const manifestPath = path.join(ROOT, '_build', 'video_manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    console.log(`\n=== DONE: ${totalProcessed} processed, ${totalSkipped} skipped ===`);
    console.log(`Videos saved to: ${WEB_VIDS_DIR}`);
}

main();
