import { Alert } from 'react-native';
import { leaveGroup } from '@/engines/MeshSession';
import { t } from '@/i18n/translations';

export function confirmLeaveGroup(groupId: string, strings: ReturnType<typeof t>, onLeft?: () => void, onManage?: () => void): void {
  Alert.alert(strings.leaveGroupConfirmTitle, strings.leaveGroupConfirmBody, [
    {text:strings.cancel, style:'cancel'},
    {
      text:strings.leaveGroup,
      style:'destructive',
      onPress:() => {
        void leaveGroup(groupId).then(result => {
          if (result === 'left') onLeft?.();
          else if (result === 'needs_admin') {
            Alert.alert(strings.cannotDemoteLastAdminTitle, strings.cannotDemoteLastAdminBody, onManage ? [
              {text:strings.cancel, style:'cancel'},
              {text:strings.editGroup, onPress:onManage},
            ] : undefined);
          }
          else Alert.alert(strings.errorBoundaryTitle);
        }).catch(() => Alert.alert(strings.errorBoundaryTitle));
      },
    },
  ]);
}
