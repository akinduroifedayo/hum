Pod::Spec.new do |s|
  s.name           = 'HumPush'
  s.version        = '1.0.0'
  s.summary        = 'Hum push: sealed-text key and wake access (#414)'
  s.description    = 'Hum push: sealed-text key and wake access (#414)'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '**/*.swift'
end
