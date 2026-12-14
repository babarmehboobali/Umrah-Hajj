require 'json'
Pod::Spec.new do |s|
  s.name = 'UmrahP2PBridge'
  s.version = '8.0.0'
  s.summary = 'Cross-OS BLE GATT + MultipeerConnectivity + libopus P2P Bridge'
  s.homepage = 'https://smartpathapps.com'
  s.license = 'MIT'
  s.author = 'SmartPath Apps'
  s.source = { :git => 'https://github.com/babarmehboobali/Umrah-Hajj.git' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.source_files = '**/*.{h,m,mm,swift}'
  s.public_header_files = 'OpusNativeCodec.h'
  s.frameworks = 'CoreBluetooth', 'MultipeerConnectivity', 'AVFoundation'
  s.dependency 'ExpoModulesCore'
  if File.exist?(File.join(__dir__, 'Frameworks', 'libopus.xcframework'))
    s.vendored_frameworks = 'Frameworks/libopus.xcframework'
  end
end
