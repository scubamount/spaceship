use nalgebra::{DMatrix, DVector, DVectorView, linalg::SVD};

const MIN_SAMPLES: usize = 3;
const MAX_SAMPLES: usize = 64;
const MAX_WIDTH: usize = 4096;
// nalgebra's default SVD deflation tolerance, distinct from our rank cutoff.
const SVD_EPSILON: f64 = 5.0 * f64::EPSILON;
const SVD_MAX_ITERATIONS: usize = 4096;

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FitRequest {
    pub donor: Vec<Vec<f64>>,
    pub recipient: Vec<Vec<f64>>,
    pub direction: Vec<f64>,
}

#[derive(serde::Serialize)]
pub struct FitResult {
    pub mapped: Vec<f64>,
    pub shuffled: Vec<f64>,
    pub rank: usize,
    pub scale: f64,
}

pub fn fit(input: FitRequest) -> Result<FitResult, String> {
    let FitRequest {
        donor,
        recipient,
        direction,
    } = input;
    let samples = donor.len();
    if samples != recipient.len() || !(MIN_SAMPLES..=MAX_SAMPLES).contains(&samples) {
        return Err(format!(
            "expected {MIN_SAMPLES}..={MAX_SAMPLES} paired anchor rows"
        ));
    }
    let donor_width = row_width(&donor, "donor")?;
    let recipient_width = row_width(&recipient, "recipient")?;
    if direction.len() != donor_width || direction.iter().any(|value| !value.is_finite()) {
        return Err("direction must have donor width and contain only finite values".into());
    }

    let (donor, donor_magnitude) = centered_transpose(donor, donor_width, "donor")?;
    let (recipient, recipient_magnitude) =
        centered_transpose(recipient, recipient_width, "recipient")?;
    let donor_norm = donor.norm();
    let recipient_norm = recipient.norm();
    let norm_ratio = recipient_norm / donor_norm;
    let magnitude_ratio = recipient_magnitude / donor_magnitude;
    let scale = if magnitude_ratio.is_normal() {
        magnitude_ratio * norm_ratio
    } else {
        // Move the quotient away from both exponent limits with an exact power of two.
        // Neither norm ratio is extreme: both matrices have already been normalized.
        let half_range = f64::MIN_POSITIVE.sqrt();
        let shift = if magnitude_ratio.is_infinite() {
            half_range
        } else {
            half_range.recip()
        };
        (recipient_magnitude * shift / donor_magnitude) * (norm_ratio / shift)
    };
    if !scale.is_finite() || scale <= 0.0 {
        return Err("centered anchor scale is out of range".into());
    }
    // Bound roundoff relative to the input norms, not to a covariance that may cancel to zero.
    let tolerance = f64::EPSILON
        * samples.max(donor_width).max(recipient_width) as f64
        * donor_norm
        * recipient_norm;

    // For centered row matrices A and B, factor Aᵀ = Q_a R_a and Bᵀ = Q_b R_b.
    // Aᵀ B = Q_a (R_a R_bᵀ) Q_bᵀ, with at most samples × samples in the SVD.
    let mut direction = DVector::from_vec(direction);
    // These coordinates are known null directions. Remove them before any rotation
    // so a large, unsupported input cannot mask a much smaller supported component.
    for (feature, component) in donor.row_iter().zip(direction.iter_mut()) {
        if *component != 0.0 && feature.iter().all(|&x| x == 0.0) {
            *component = 0.0;
        }
    }
    // Orthogonal maps preserve length, but a Householder update forms 2 * dot(axis, d).
    // Only rescale near the range limits; binary scaling leaves ordinary pushes unchanged.
    let peak = direction.amax();
    let direction_unit = if peak > f64::MAX / (4.0 * (donor_width as f64).sqrt()) {
        1024.0
    } else if peak != 0.0 && peak < f64::MIN_POSITIVE * 1024.0 {
        f64::MIN_POSITIVE
    } else {
        1.0
    };
    if direction_unit != 1.0 {
        direction.unscale_mut(direction_unit);
    }
    let donor_qr = donor.qr();
    donor_qr.q_tr_mul(&mut direction);
    let donor_r = donor_qr.unpack_r();
    let direction = direction.rows(0, donor_r.nrows());
    let recipient_qr = recipient.qr();
    let mut recipient_r = recipient_qr.r();

    let aligned = cross_covariance(&donor_r, &recipient_r);
    let (rank, mapped) = map_core(aligned, &direction, tolerance)?
        .ok_or("paired anchors have no supported cross-covariance")?;

    // Rotate one whole column in column-major storage: pair donor i with recipient i + 1
    // (wrapping). Centering, Q_b and the scale are unchanged by this permutation.
    let column_size = recipient_r.nrows();
    recipient_r.as_mut_slice().rotate_left(column_size);
    let control = cross_covariance(&donor_r, &recipient_r);
    let shuffled = map_core(control, &direction, tolerance)?;

    let recipient_q = recipient_qr.q();
    let mapped = lift(&recipient_q, mapped, scale, direction_unit)?;
    let shuffled = match shuffled {
        Some((_, direction)) => lift(&recipient_q, direction, scale, direction_unit)?,
        // An empty control span is a zero map, not a failed aligned fit.
        None => vec![0.0; recipient_width],
    };
    Ok(FitResult {
        mapped,
        shuffled,
        rank,
        scale,
    })
}

fn row_width(rows: &[Vec<f64>], label: &str) -> Result<usize, String> {
    let width = rows[0].len();
    if !(1..=MAX_WIDTH).contains(&width) {
        return Err(format!("{label} anchor width must be in 1..={MAX_WIDTH}"));
    }
    if rows.iter().any(|row| row.len() != width) {
        return Err(format!("{label} anchor rows must be rectangular"));
    }
    if rows.iter().flatten().any(|value| !value.is_finite()) {
        return Err(format!("{label} anchors must contain only finite values"));
    }
    Ok(width)
}

fn centered_transpose(
    rows: Vec<Vec<f64>>,
    width: usize,
    label: &str,
) -> Result<(DMatrix<f64>, f64), String> {
    let samples = rows.len();
    let mut data = Vec::with_capacity(width * samples);
    for row in rows {
        data.extend(row);
    }
    let mut values = DMatrix::from_vec(width, samples, data);
    // Subtract each feature's midrange before averaging: constants become exactly zero
    // and even opposite, near-maximum finite values have representable differences.
    let mut magnitude = 0.0_f64;
    for mut feature in values.row_iter_mut() {
        let origin = feature.min().midpoint(feature.max());
        feature.add_scalar_mut(-origin);
        magnitude = magnitude.max(feature.amax());
    }
    if magnitude == 0.0 {
        return Err(format!("{label} anchors have no variance"));
    }
    values.unscale_mut(magnitude);
    // QR squares its normalized pivots. A subnormal squared norm can yield a
    // signed-zero diagonal that multiplies later supported directions by -1.
    let min_pivot = f64::MIN_POSITIVE.sqrt();
    for mut feature in values.row_iter_mut() {
        let mean = feature.iter().sum::<f64>() / samples as f64;
        for value in feature.iter_mut() {
            *value -= mean;
            if value.abs() < min_pivot {
                *value = 0.0;
            }
        }
    }
    Ok((values, magnitude))
}

fn cross_covariance(donor: &DMatrix<f64>, recipient: &DMatrix<f64>) -> DMatrix<f64> {
    DMatrix::from_fn(donor.nrows(), recipient.nrows(), |i, j| {
        donor.row(i).dot(&recipient.row(j))
    })
}

fn map_core(
    covariance: DMatrix<f64>,
    direction: &DVectorView<'_, f64>,
    tolerance: f64,
) -> Result<Option<(usize, DVector<f64>)>, String> {
    let svd = SVD::try_new(covariance, true, true, SVD_EPSILON, SVD_MAX_ITERATIONS)
        .ok_or("compact alignment SVD did not converge")?;
    let rank = svd.rank(tolerance);
    if rank == 0 {
        return Ok(None);
    }
    // V_r U_rᵀ maps only directions supported by this covariance. This is a
    // steering difference: unlike the affine map for a full key, it uses no means.
    let u = svd.u.expect("computed left singular vectors");
    let v_t = svd.v_t.expect("computed right singular vectors");
    let weights = u.columns(0, rank).tr_mul(direction);
    Ok(Some((rank, v_t.rows(0, rank).tr_mul(&weights))))
}

fn lift(
    q: &DMatrix<f64>,
    direction: DVector<f64>,
    scale: f64,
    direction_unit: f64,
) -> Result<Vec<f64>, String> {
    let mut mapped = q * direction;
    let combined = scale * direction_unit;
    if combined.is_normal() || (direction_unit >= 1.0 && combined.is_finite()) {
        mapped *= combined;
    } else {
        // Do not overflow or round a factor down to subnormal precision before it
        // meets its coordinate. Only the final output must fit.
        mapped *= scale;
        mapped *= direction_unit;
    }
    if mapped.iter().any(|value| !value.is_finite()) {
        return Err("mapped direction is out of range".into());
    }
    Ok(mapped.data.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request<const N: usize, const D: usize, const R: usize>(
        donor: [[f64; D]; N],
        recipient: [[f64; R]; N],
        direction: [f64; D],
    ) -> FitRequest {
        FitRequest {
            donor: donor.into_iter().map(Vec::from).collect(),
            recipient: recipient.into_iter().map(Vec::from).collect(),
            direction: direction.into(),
        }
    }

    fn close(actual: &[f64], expected: &[f64]) {
        assert_eq!(actual.len(), expected.len());
        for (index, (&a, &b)) in actual.iter().zip(expected).enumerate() {
            assert!((a - b).abs() < 1e-11, "component {index}: {a} != {b}");
        }
    }

    fn rejects(input: FitRequest, expected: &str) {
        let message = fit(input).err().expect("expected calibration to fail");
        assert!(message.contains(expected), "unexpected error: {message}");
    }

    #[test]
    fn maps_a_scaled_reflection_between_different_widths() {
        let donor = [[-2.0, 0.0], [1.0, 1.0], [3.0, -2.0], [0.0, 2.0]];
        let recipient = donor.map(|[x, y]| [-2.5 * x, 0.0, 2.5 * y]);
        let fitted = fit(request(donor, recipient, [1.25, -2.0])).unwrap();
        assert_eq!(fitted.rank, 2);
        close(&[fitted.scale], &[2.5]);
        close(&fitted.mapped, &[-3.125, 0.0, -5.0]);
    }

    #[test]
    fn translating_anchors_does_not_translate_the_direction() {
        let donor = [[-1.0, 3.0], [0.0, -2.0], [2.0, 4.0]];
        let recipient = donor.map(|[x, y]| [-y, x]);
        let direction = [0.25, -3.0];
        let original = fit(request(donor, recipient, direction)).unwrap();
        let shifted = fit(request(
            donor.map(|[x, y]| [x + 13.0, y - 23.0]),
            recipient.map(|[x, y]| [x - 222.0, y + 0.125]),
            direction,
        ))
        .unwrap();
        assert_eq!(shifted.rank, original.rank);
        close(&[shifted.scale], &[original.scale]);
        close(&shifted.mapped, &original.mapped);
        close(&shifted.shuffled, &original.shuffled);
    }

    #[test]
    fn control_deranges_pairs_deterministically_at_sample_limit() {
        let donor: [[f64; 1]; 64] = std::array::from_fn(|i| [[-3.0], [-1.0], [1.0], [3.0]][i % 4]);
        let recipient = donor.map(|[x]| [2.0 * x]);
        let first = fit(request(donor, recipient, [4.0])).unwrap();
        let second = fit(request(donor, recipient, [4.0])).unwrap();
        assert_eq!(first.rank, 1);
        close(&[first.scale], &[2.0]);
        close(&first.mapped, &[8.0]);
        close(&first.shuffled, &[-8.0]);
        assert_eq!(first.shuffled, second.shuffled);
    }

    #[test]
    fn an_orthogonal_control_does_not_invalidate_the_aligned_fit() {
        let donor = [[-1.0], [0.0], [1.0], [0.0]];
        let recipient = donor.map(|[x]| [3.0 * x]);
        let fitted = fit(request(donor, recipient, [2.0])).unwrap();
        assert_eq!(fitted.rank, 1);
        close(&fitted.mapped, &[6.0]);
        close(&fitted.shuffled, &[0.0]);
    }

    #[test]
    fn extreme_but_proportional_anchors_have_nonzero_rank() {
        for (magnitude, scale) in [(1e-200, 2.0), (f64::MAX, 0.5)] {
            let donor = [[-magnitude], [0.0], [magnitude]];
            let recipient = donor.map(|[x]| [scale * x]);
            let fitted = fit(request(donor, recipient, [3.0])).unwrap();
            assert_eq!(fitted.rank, 1);
            close(&[fitted.scale], &[scale]);
            close(&fitted.mapped, &[3.0 * scale]);
        }
    }

    #[test]
    fn frobenius_scale_survives_an_overflowing_magnitude_ratio() {
        let donor = [[0.0, 0.0], [0.5, 0.5], [0.5, 0.5]];
        let recipient = [[0.0], [1e308], [1e308]];
        let fitted = fit(request(donor, recipient, [1.0, 0.0])).unwrap();
        assert_eq!(fitted.rank, 1);
        close(&[fitted.scale / 1e308], &[std::f64::consts::SQRT_2]);
        close(&[fitted.mapped[0] / 1e308], &[1.0]);
        close(&[fitted.shuffled[0] / 1e308], &[-1.0]);
    }

    #[test]
    fn frobenius_scale_can_be_subnormal_even_when_the_magnitude_ratio_rounds_to_zero() {
        let quantum = f64::from_bits(1);
        let donor = [[0.0], [4.0], [4.0]];
        let recipient = [[0.0; 16], [quantum; 16], [quantum; 16]];
        let fitted = fit(request(donor, recipient, [4.0])).unwrap();
        assert_eq!(fitted.scale, quantum);
        assert_eq!(fitted.mapped, vec![quantum; 16]);
        assert_eq!(fitted.shuffled, vec![-quantum; 16]);
    }

    #[test]
    fn tiny_signed_pivot_does_not_reverse_a_supported_direction() {
        let donor = [[-1e-200, 0.0], [1e-200, 1.0], [0.0, -1.0]];
        let recipient = [[0.0], [1.0], [-1.0]];
        let fitted = fit(request(donor, recipient, [0.0, 1.0])).unwrap();
        assert_eq!(fitted.rank, 1);
        close(&fitted.mapped, &[1.0]);
        close(&fitted.shuffled, &[-1.0]);
    }

    #[test]
    fn reflectors_preserve_huge_and_subnormal_directions() {
        let anchors = [[-1.0], [0.0], [1.0]];
        for push in [1e308, f64::from_bits(1)] {
            let fitted = fit(request(anchors, anchors, [push])).unwrap();
            close(&[fitted.mapped[0] / push], &[1.0]);
            close(&[fitted.shuffled[0] / push], &[-1.0]);
        }
        // Restoring units before the final multiply would round 0.75 quanta to one.
        let recipient = anchors.map(|[x]| [x * (0.75 * f64::EPSILON)]);
        let fitted = fit(request(anchors, recipient, [4.0 * f64::MIN_POSITIVE])).unwrap();
        assert_eq!(fitted.mapped, [f64::from_bits(3)]);
        assert_eq!(fitted.shuffled, [-f64::from_bits(3)]);
        rejects(
            request(anchors, [[-2.0], [0.0], [2.0]], [1e308]),
            "out of range",
        );
    }

    #[test]
    fn a_huge_unsupported_component_does_not_overflow_a_finite_projection() {
        // Both features vary, but only the first correlates with the recipient,
        // before and after the cyclic shift. The two scale factors alone overflow.
        let donor = [[1.0, 0.0], [-1.0, 1.0], [1.0, 0.0], [-1.0, -1.0]];
        let recipient = donor.map(|[x, _]| [1e308 * x]);
        let fitted = fit(request(donor, recipient, [1.0, 1e308])).unwrap();
        close(&[fitted.scale / 1e308], &[2.0 / 6.0_f64.sqrt()]);
        close(&[fitted.mapped[0] / fitted.scale], &[1.0]);
        close(&[fitted.shuffled[0] / fitted.scale], &[-1.0]);

        let donor = [[0.0, -1.0], [0.0, 0.0], [0.0, 1.0]];
        let recipient = [[-1e200], [0.0], [1e200]];
        let fitted = fit(request(donor, recipient, [1e308, 1.0])).unwrap();
        close(&[fitted.mapped[0] / 1e200], &[1.0]);
    }

    #[test]
    fn projects_wide_directions_onto_each_fit_supported_span() {
        let mut donor = vec![vec![0.0; 2048]; 4];
        let mut recipient = vec![vec![0.0; 4096]; 4];
        let samples = [
            [1.0, 1.0, 1.0],
            [-1.0, 1.0, -1.0],
            [1.0, -1.0, -1.0],
            [-1.0, -1.0, 1.0],
        ];
        for (i, [a, b, c]) in samples.into_iter().enumerate() {
            donor[i][17] = a;
            donor[i][2024] = b;
            recipient[i][41] = 2.0 * a;
            recipient[i][4095] = 2.0 * c;
        }
        let mut direction = vec![0.0; 2048];
        direction[17] = 3.0;
        direction[2024] = 7.0;
        direction[0] = 11.0;
        let fitted = fit(FitRequest {
            donor,
            recipient,
            direction,
        })
        .unwrap();
        assert_eq!(fitted.rank, 1);
        close(&[fitted.scale], &[2.0]);
        let mut expected = vec![0.0; 4096];
        expected[41] = 6.0;
        close(&fitted.mapped, &expected);
        // The shift correlates b with -c, so the control supports a second dimension.
        expected[41] = -6.0;
        expected[4095] = -14.0;
        close(&fitted.shuffled, &expected);
    }

    #[test]
    fn rejects_malformed_anchors_and_directions() {
        let valid = || request([[-1.0], [0.0], [1.0]], [[-1.0], [0.0], [1.0]], [1.0]);
        rejects(request([[0.0]; 2], [[0.0]; 2], [1.0]), "paired anchor rows");
        rejects(
            request([[0.0]; 65], [[0.0]; 65], [1.0]),
            "paired anchor rows",
        );
        let mut unpaired = valid();
        unpaired.recipient.pop();
        rejects(unpaired, "paired anchor rows");
        rejects(request([[]; 3], [[0.0]; 3], []), "donor anchor width");
        let mut too_wide = valid();
        too_wide.recipient = vec![vec![0.0; 4097]; 3];
        rejects(too_wide, "recipient anchor width");
        let mut ragged = valid();
        ragged.recipient[1].push(1.0);
        rejects(ragged, "rectangular");
        let mut bad_donor = valid();
        bad_donor.donor[0][0] = f64::NAN;
        rejects(bad_donor, "donor anchors must contain only finite values");
        let mut bad_recipient = valid();
        bad_recipient.recipient[1][0] = f64::INFINITY;
        rejects(
            bad_recipient,
            "recipient anchors must contain only finite values",
        );
        let mut wrong_width = valid();
        wrong_width.direction.push(1.0);
        rejects(wrong_width, "direction must have donor width");
        let mut bad_direction = valid();
        bad_direction.direction[0] = f64::NEG_INFINITY;
        rejects(bad_direction, "direction must have donor width");
    }

    #[test]
    fn rejects_constant_or_uncorrelated_anchors() {
        let varying = [[-1.0], [0.0], [1.0], [0.0]];
        let constant = [[0.1]; 4];
        rejects(
            request(constant, varying, [1.0]),
            "donor anchors have no variance",
        );
        rejects(
            request(varying, constant, [1.0]),
            "recipient anchors have no variance",
        );
        let orthogonal = [[0.0], [1.0], [0.0], [-1.0]];
        rejects(
            request(varying, orthogonal, [1.0]),
            "no supported cross-covariance",
        );
    }
}
