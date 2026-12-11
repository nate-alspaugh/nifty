use crate::models::ColorSwatch;
use image::{imageops::FilterType, DynamicImage};

/// Programmatically extracts 5 visually distinct, true-pixel colors from any image
/// (including ultra-tall landing pages) using k-means clustering with accent awareness.
pub fn extract_dominant_colors(img: &DynamicImage, count: usize) -> Vec<ColorSwatch> {
    // Use resize_exact(96, 96) so tall 1:7 landing pages still yield 9,216 balanced samples
    let small = img.resize_exact(96, 96, FilterType::Triangle).to_rgba8();
    let mut pixels: Vec<[f32; 3]> = Vec::with_capacity((small.width() * small.height()) as usize);

    for p in small.pixels() {
        if p[3] < 128 {
            continue;
        }
        pixels.push([p[0] as f32, p[1] as f32, p[2] as f32]);
    }

    if pixels.is_empty() {
        return default_palette();
    }

    // Cluster into more buckets (8) then pick the 5 most visually distinct & representative
    let cluster_k = 8usize.min(pixels.len());
    let mut centroids: Vec<[f32; 3]> = Vec::with_capacity(cluster_k);

    // Seed 0: highest-chroma vivid pixel so small electric accents (like acid lime) are never lost
    let first = pixels
        .iter()
        .max_by(|a, b| chroma(a).partial_cmp(&chroma(b)).unwrap_or(std::cmp::Ordering::Equal))
        .copied()
        .unwrap_or(pixels[0]);
    centroids.push(first);

    while centroids.len() < cluster_k {
        let mut best_pixel = pixels[0];
        let mut best_score = -1.0_f32;
        for px in &pixels {
            let min_dist = centroids
                .iter()
                .map(|c| sq_dist(px, c))
                .fold(f32::MAX, f32::min);
            let score = min_dist * (1.0 + chroma(px) * 0.45);
            if score > best_score {
                best_score = score;
                best_pixel = *px;
            }
        }
        if best_score <= 4.0 {
            break;
        }
        centroids.push(best_pixel);
    }

    let mut cluster_counts = vec![0usize; centroids.len()];
    for _ in 0..10 {
        let mut sums = vec![[0.0_f32; 3]; centroids.len()];
        cluster_counts.fill(0);

        for px in &pixels {
            let mut best_idx = 0;
            let mut best_d = f32::MAX;
            for (idx, c) in centroids.iter().enumerate() {
                let d = sq_dist(px, c);
                if d < best_d {
                    best_d = d;
                    best_idx = idx;
                }
            }
            sums[best_idx][0] += px[0];
            sums[best_idx][1] += px[1];
            sums[best_idx][2] += px[2];
            cluster_counts[best_idx] += 1;
        }

        for (idx, c) in centroids.iter_mut().enumerate() {
            let n = cluster_counts[idx];
            if n > 0 {
                c[0] = sums[idx][0] / n as f32;
                c[1] = sums[idx][1] / n as f32;
                c[2] = sums[idx][2] / n as f32;
            }
        }
    }

    // Score clusters: balance real pixel area with saturation lift so accents shine in the mesh
    let mut ranked: Vec<([f32; 3], f32)> = centroids
        .into_iter()
        .zip(cluster_counts)
        .filter(|(_, cnt)| *cnt >= 12) // ignore 1-pixel compression noise
        .map(|(rgb, cnt)| {
            let area = (cnt as f32).sqrt();
            let weight = area * (0.65 + chroma(&rgb) * 1.35);
            (rgb, weight)
        })
        .collect();

    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    // Pick visually distinct swatches (min RGB Euclidean distance >= 36)
    let mut picked: Vec<[f32; 3]> = Vec::new();
    for (rgb, _) in &ranked {
        let distinct = picked.iter().all(|p| sq_dist(rgb, p).sqrt() >= 36.0);
        if distinct {
            picked.push(*rgb);
        }
        if picked.len() >= count {
            break;
        }
    }

    // If image is super monochrome, relax threshold to fill up to 3 swatches
    if picked.len() < 3 {
        for (rgb, _) in &ranked {
            let distinct = picked.iter().all(|p| sq_dist(rgb, p).sqrt() >= 14.0);
            if distinct {
                picked.push(*rgb);
            }
            if picked.len() >= count.min(3) {
                break;
            }
        }
    }

    let result: Vec<ColorSwatch> = picked
        .into_iter()
        .map(|rgb| {
            let r = rgb[0].round().clamp(0.0, 255.0) as u8;
            let g = rgb[1].round().clamp(0.0, 255.0) as u8;
            let b = rgb[2].round().clamp(0.0, 255.0) as u8;
            ColorSwatch {
                hex: format!("#{:02X}{:02X}{:02X}", r, g, b),
                name: approximate_color_name(r, g, b).to_string(),
            }
        })
        .collect();

    if result.is_empty() {
        default_palette()
    } else {
        result
    }
}

fn sq_dist(a: &[f32; 3], b: &[f32; 3]) -> f32 {
    let dr = a[0] - b[0];
    let dg = a[1] - b[1];
    let db = a[2] - b[2];
    dr * dr + dg * dg + db * db
}

fn chroma(rgb: &[f32; 3]) -> f32 {
    let max = rgb[0].max(rgb[1]).max(rgb[2]);
    let min = rgb[0].min(rgb[1]).min(rgb[2]);
    (max - min) / 255.0
}

fn default_palette() -> Vec<ColorSwatch> {
    vec![
        ColorSwatch { hex: "#1C1C1E".into(), name: "Obsidian".into() },
        ColorSwatch { hex: "#6366F1".into(), name: "Indigo".into() },
        ColorSwatch { hex: "#F4F4F5".into(), name: "Soft Mist".into() },
    ]
}

fn approximate_color_name(r: u8, g: u8, b: u8) -> &'static str {
    let rf = r as f32 / 255.0;
    let gf = g as f32 / 255.0;
    let bf = b as f32 / 255.0;
    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let l = (max + min) / 2.0;
    let d = max - min;

    if d < 0.075 {
        if l < 0.12 {
            return "Obsidian";
        } else if l < 0.28 {
            return "Charcoal";
        } else if l < 0.52 {
            return "Graphite";
        } else if l < 0.74 {
            return "Cool Silver";
        } else if l < 0.90 {
            return "Soft Mist";
        } else {
            return "Off-White";
        }
    }

    let hue = if (max - rf).abs() < f32::EPSILON {
        60.0 * (((gf - bf) / d).rem_euclid(6.0))
    } else if (max - gf).abs() < f32::EPSILON {
        60.0 * (((bf - rf) / d) + 2.0)
    } else {
        60.0 * (((rf - gf) / d) + 4.0)
    };

    match hue as u32 {
        0..=14 | 345..=360 => if l < 0.30 { "Deep Crimson" } else if l > 0.72 { "Soft Blush" } else { "Coral Red" },
        15..=38 => if l < 0.34 { "Burnt Rust" } else if l > 0.72 { "Warm Peach" } else { "Signal Orange" },
        39..=64 => if l < 0.36 { "Deep Olive" } else if l > 0.74 { "Warm Cream" } else { "Warm Gold" },
        65..=98 => if l < 0.32 { "Pine Moss" } else if l > 0.65 { "Acid Lime" } else { "Chartreuse" },
        99..=155 => if l < 0.26 { "Deep Pine" } else if l > 0.72 { "Soft Sage" } else { "Vibrant Green" },
        156..=198 => if l < 0.30 { "Deep Teal" } else if l > 0.72 { "Ice Cyan" } else { "Electric Cyan" },
        199..=245 => if l < 0.30 { "Midnight Blue" } else if l > 0.72 { "Cloud Blue" } else { "Cobalt Blue" },
        246..=292 => if l < 0.32 { "Deep Violet" } else if l > 0.72 { "Soft Lavender" } else { "Electric Purple" },
        _ => if l < 0.34 { "Plum" } else if l > 0.72 { "Rose Quartz" } else { "Magenta" },
    }
}
