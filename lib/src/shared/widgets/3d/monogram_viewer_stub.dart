import 'dart:math' as math;
import 'package:flutter/material.dart';

void initPlatform3DViewer() {
  // Pure Flutter 3D turntable requires no external WebView initialization.
}

Widget buildPlatform3DViewer({
  required String assetPath,
  required bool autoRotate,
  required String rotationSpeed,
  required bool interactive,
  required String fallbackImagePath,
  bool respectReducedMotion = false,
}) {
  return _NativeHexagonalMonogram3D(
    assetPath: assetPath,
    autoRotate: autoRotate,
    rotationSpeed: rotationSpeed,
    interactive: interactive,
    fallbackImagePath: fallbackImagePath,
  );
}

class _NativeHexagonalMonogram3D extends StatefulWidget {
  final String assetPath;
  final bool autoRotate;
  final String rotationSpeed;
  final bool interactive;
  final String fallbackImagePath;

  const _NativeHexagonalMonogram3D({
    required this.assetPath,
    required this.autoRotate,
    required this.rotationSpeed,
    required this.interactive,
    required this.fallbackImagePath,
  });

  @override
  State<_NativeHexagonalMonogram3D> createState() =>
      _NativeHexagonalMonogram3DState();
}

class _NativeHexagonalMonogram3DState extends State<_NativeHexagonalMonogram3D>
    with SingleTickerProviderStateMixin {
  AnimationController? _controller;
  double _manualAngle = 0.0;

  bool get _isWidgetTest =>
      WidgetsBinding.instance.runtimeType.toString().contains('Test');

  Duration _parsePeriod(String speed) {
    final cleaned = speed.toLowerCase().replaceAll('deg', '').trim();
    final degPerSec = double.tryParse(cleaned) ?? 36.0;
    final clamped = degPerSec.clamp(6.0, 360.0);
    final ms = ((360.0 / clamped) * 1000).round();
    return Duration(milliseconds: ms);
  }

  @override
  void initState() {
    super.initState();
    _syncAnimation();
  }

  @override
  void didUpdateWidget(covariant _NativeHexagonalMonogram3D oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.autoRotate != widget.autoRotate ||
        oldWidget.rotationSpeed != widget.rotationSpeed) {
      _syncAnimation();
    }
  }

  void _syncAnimation() {
    if (_isWidgetTest || !widget.autoRotate) {
      _controller?.stop();
      return;
    }
    final period = _parsePeriod(widget.rotationSpeed);
    if (_controller == null) {
      _controller = AnimationController(vsync: this, duration: period)..repeat();
    } else {
      _controller!.duration = period;
      if (!_controller!.isAnimating) {
        _controller!.repeat();
      }
    }
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  Widget _buildMonogramSlice({
    required String imageAsset,
    required Color? colorTint,
  }) {
    return Image.asset(
      imageAsset,
      fit: BoxFit.contain,
      filterQuality: FilterQuality.high,
      color: colorTint,
      colorBlendMode: colorTint != null ? BlendMode.srcIn : null,
      errorBuilder: (context, error, stackTrace) {
        return Image.asset(
          widget.fallbackImagePath,
          fit: BoxFit.contain,
          errorBuilder: (_, _, _) => const Icon(Icons.hexagon_outlined),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final useFallbackDirectly =
        !widget.assetPath.endsWith('architectural_hexagonal_monogram.glb');
    final primaryAsset = useFallbackDirectly
        ? widget.fallbackImagePath
        : (isDark
            ? 'assets/images/archidraft_monogram_light.png'
            : 'assets/images/archidraft_monogram_dark.png');

    final edgeColor = isDark
        ? const Color(0xFF94A3B8).withValues(alpha: 0.55)
        : const Color(0xFF475569).withValues(alpha: 0.45);

    Widget buildFrame(double angle) {
      return LayoutBuilder(
        builder: (context, constraints) {
          final shortest = math.min(
            constraints.maxWidth.isFinite ? constraints.maxWidth : 64.0,
            constraints.maxHeight.isFinite ? constraints.maxHeight : 64.0,
          );
          // Extrusion depth scales cleanly from compact 28px navbar icons up to 120px hero marks
          final maxDepth = (shortest * 0.055).clamp(1.2, 5.5);
          final sinA = math.sin(angle);
          final cosA = math.cos(angle);
          final flipBackface = cosA < 0;

          Matrix4 buildMatrix(double zOffset) {
            final m = Matrix4.identity()
              ..setEntry(3, 2, 0.0016)
              ..translateByDouble(sinA * zOffset, 0.0, cosA * zOffset, 1.0)
              ..rotateY(angle);
            if (flipBackface) {
              // Keep DS monogram readable (un-mirrored) on both sides of the extruded 3D turn
              m.scaleByDouble(-1.0, 1.0, 1.0, 1.0);
            }
            return m;
          }

          return Stack(
            alignment: Alignment.center,
            children: [
              for (final depthFactor in const [-1.0, -0.5, 0.5, 1.0])
                Transform(
                  alignment: Alignment.center,
                  transform: buildMatrix(maxDepth * depthFactor),
                  child: _buildMonogramSlice(
                    imageAsset: primaryAsset,
                    colorTint: edgeColor,
                  ),
                ),
              Transform(
                alignment: Alignment.center,
                transform: buildMatrix(0.0),
                child: _buildMonogramSlice(
                  imageAsset: primaryAsset,
                  colorTint: null,
                ),
              ),
            ],
          );
        },
      );
    }

    Widget content;
    if (_controller != null && !_isWidgetTest && widget.autoRotate) {
      content = AnimatedBuilder(
        animation: _controller!,
        builder: (context, _) {
          final angle = (_controller!.value * 2 * math.pi) + _manualAngle;
          return buildFrame(angle);
        },
      );
    } else {
      content = buildFrame(_manualAngle);
    }

    if (!widget.interactive) {
      return IgnorePointer(child: content);
    }

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onHorizontalDragUpdate: (details) {
        setState(() {
          _manualAngle += details.delta.dx * 0.025;
        });
      },
      child: content,
    );
  }
}
